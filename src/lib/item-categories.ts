/** Catégories et types d’objets proposés (le type remplit le nom). */
export const CATEGORY_TYPES: Record<string, string[]> = {
  "Électronique": ["Smartphone", "Ordinateur portable", "Ordinateur fixe", "Tablette", "Liseuse", "Téléviseur", "Écran", "Appareil photo", "Caméra", "Casque", "Écouteurs", "Enceinte", "Montre connectée", "Imprimante", "Scanner"],
  "Électroménager": ["Réfrigérateur", "Congélateur", "Lave-linge", "Sèche-linge", "Lave-vaisselle", "Four", "Micro-ondes", "Plaque de cuisson", "Hotte", "Aspirateur", "Machine à café", "Climatiseur", "Radiateur"],
  "Cuisine": ["Robot cuisine", "Blender", "Grille-pain", "Bouilloire", "Friteuse", "Batterie de casseroles", "Couteaux"],
  "Meuble": ["Canapé", "Fauteuil", "Lit", "Matelas", "Table", "Bureau", "Chaise", "Armoire", "Dressing", "Bibliothèque", "Meuble de rangement"],
  "Maison & jardin": ["Tondeuse", "Taille-haie", "Barbecue", "Salon de jardin", "Luminaire", "Literie", "Alarme", "Robot piscine"],
  "Bricolage": ["Perceuse", "Visseuse", "Scie", "Ponceuse", "Nettoyeur haute pression", "Escabeau", "Caisse à outils"],
  "Mobilité": ["Voiture", "Moto", "Scooter", "Vélo", "Vélo électrique", "Trottinette électrique", "Camping-car", "Remorque", "Pièce auto"],
  "Sport": ["Tapis de course", "Vélo d’appartement", "Raquette", "Ski", "Chaussures de sport", "Montre GPS", "Tente"],
  "Enfant": ["Poussette", "Siège auto", "Lit bébé", "Chaise haute", "Babyphone", "Porte-bébé"],
  "Jeux": ["Console", "Manette", "Jeu vidéo", "Jeu de société", "Jouet", "Casque VR"],
  "Musique": ["Guitare", "Piano", "Platine vinyle", "Ampli", "Micro"],
  "Santé & beauté": ["Sèche-cheveux", "Lisseur", "Rasoir", "Brosse à dents électrique", "Tensiomètre", "Balance"],
  "Accessoires": ["Sac", "Valise", "Portefeuille", "Bijou", "Montre", "Lunettes"],
  "Vêtements": ["Manteau", "Chaussures", "Veste", "Pantalon"],
  "Animaux": ["Arbre à chat", "Fontaine", "Distributeur", "Niche"],
  "Bureau": ["Fauteuil de bureau", "Lampe de bureau", "Déchiqueteuse", "Calculatrice"],
  "Autre": [],
};
export const CATEGORIES = Object.keys(CATEGORY_TYPES);

/** Classify the product name, never the retailer or advertising text. */
const aliases: Record<string, string[]> = {
  "Électronique": ["télévision", "tv", "téléphone", "ordinateur", "casque audio", "écouteur"],
  "Électroménager": ["cafetière", "fer à repasser", "frigo", "sèche linge", "lave linge", "lave vaisselle", "micro ondes"],
  "Cuisine": ["poêle", "air fryer", "airfryer", "robot pâtissier", "grille pain"],
  "Meuble": ["commode", "étagère", "chevet"],
  "Sport": ["haltère", "rameur", "tapis de sol", "vélo elliptique"],
  "Jeux": ["PlayStation", "Xbox", "Nintendo Switch", "Lego", "puzzle"],
  "Bricolage": ["marteau", "outillage", "visserie"],
  "Vêtements": ["pull", "t-shirt", "sneaker", "basket", "jean"],
  "Accessoires": ["sac à dos", "ceinture", "parapluie"],
  "Maison & jardin": ["piscine", "parasol", "tondeuse robot"],
};
const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function inferProductCategory(name: string | undefined): string | undefined {
  const product = " " + normalize(name ?? "") + " ";
  // Distinguish grooming tools before the generic garden keyword wins.
  if (/\btondeuses?\b/.test(product) &&
      /\b(?:barbe|cheveux|homme|rasage|moustache|corps|visage|beard|hair)\b/.test(product) &&
      !/\b(?:gazon|pelouse|jardin|autoportee)\b/.test(product)) return "Santé & beauté";
  const scores = CATEGORIES.map(category => {
    const terms = [...(CATEGORY_TYPES[category] ?? []), ...(aliases[category] ?? [])];
    const score = Math.max(0, ...terms.map(normalize).filter(term => term && product.includes(" " + term + " ")).map(term => term.length));
    return { category, score };
  }).sort((a, b) => b.score - a.score);
  const best = scores[0];
  return best && best.score > 0 && best.score > (scores[1]?.score ?? 0) ? best.category : undefined;
}

export function resolveReceiptCategory(fields: { name?: string; category?: string }): string | undefined {
  if (!fields.name?.trim()) return undefined;
  return inferProductCategory(fields.name) ??
    (fields.category && fields.category !== "Autre" && CATEGORIES.includes(fields.category) ? fields.category : undefined);
}
