import { describe, expect, it } from "vitest";
import { parseReceipt, parseReceiptItems } from "@/lib/scan";
import { inferProductCategory, resolveReceiptCategory } from "@/lib/item-categories";

const TICKET_ELECTRO = `MAGASIN BOULANGER
12 RUE DE LA PAIX 75002 PARIS
TICKET N° 004512
LE 14/03/2025 18:42

CASQUE SONY WH-1000XM5
1 x 349,99 €
TVA 20% 58,33 €
TOTAL 349,99 €
CARTE BANCAIRE 349,99 €
MERCI DE VOTRE VISITE`;

const TICKET_MEUBLE = `IKEA
MAGASIN DE VILLEJUIF
CANAPÉ 3 PLACES GRÖNLID
2 499,00 €
LE 25/11/2024
TOTAL 2 499,00 €`;

describe("lecture d'un justificatif", () => {
  it("relève la date, le magasin, la marque, la catégorie et le nom de l'objet", () => {
    const fields = parseReceipt(TICKET_ELECTRO);
    expect(fields.purchase_date).toBe("2025-03-14");
    expect(fields.store).toBe("Boulanger");
    expect(fields.brand).toBe("Sony");
    expect(fields.category).toBe("Électronique");
    expect(fields.name).toMatch(/CASQUE/i);
  });

  it("reconnaît un ticket de meuble avec une date française", () => {
    const fields = parseReceipt(TICKET_MEUBLE);
    expect(fields.purchase_date).toBe("2024-11-25");
    expect(fields.store).toBe("IKEA");
    expect(fields.category).toBe("Meuble");
    expect(fields.name).toMatch(/CANAP/i);
  });

  it("ne devine rien sur un justificatif illisible", () => {
    expect(parseReceipt("   \n  ")).toEqual({});
  });
});


describe("numéro de facture lu sur le ticket", () => {
  it("repère le numéro et la date de facture", () => {
    const r = parseReceipt("DARTY\nFacture N° FA-2025-0142\nDate 12/03/2025\nCasque Sony 99,00 €");
    expect(r.order_number).toBe("FA-2025-0142");
    expect(r.order_date).toBe("2025-03-12");
  });

  it("repère le numéro quand l'OCR perd le signe ° après le n", () => {
    const r = parseReceipt("MAGASIN BOULANGER\nFacture n FA-2025-0187\nDate : 12/03/2025\nSONY Casque WH-1000XM5");
    expect(r.order_number).toBe("FA-2025-0187");
    expect(r.order_date).toBe("2025-03-12");
  });

  it("prend le numéro quand il est sur la ligne suivante", () => {
    const r = parseReceipt("CARREFOUR\nFacture\nN° 004512\n14/03/2025");
    expect(r.order_number).toBe("004512");
  });

  it("ne confond pas un montant avec un numéro de facture", () => {
    const r = parseReceipt("LEROY MERLIN\nFacture\nTOTAL 349,99\n14/03/2025");
    expect(r.order_number).toBeUndefined();
  });

  it("ignore la date quand le numéro est sur la même ligne", () => {
    const r = parseReceipt("DARTY\nFacture du 12/03/2025 n° FA-2025-0187");
    expect(r.order_number).toBe("FA-2025-0187");
  });
});

describe("prix lu sur le ticket", () => {
  it("lit le total et ignore la TVA", () => {
    expect(parseReceipt("TVA 20% 58,33\nTOTAL 1 299,90 €\n").price).toBe("1299.90");
  });
});

describe("factures avec publicité et dates manquantes", () => {
  it("choisit la bouilloire et non la rubrique téléphonique", () => {
    const fields = parseReceipt("BOULANGER\nPar Téléphone\nService après vente\nRÉFÉRENCE DE L’ACHAT\nEncaissé au nom et pour le compte de\nBOUILLOIRE À TEMPÉRATURE RÉGLABLE SENYA\nTOTAL TTC (Euros) 29,99\nMerci de votre visite");
    expect(fields).toMatchObject({ name: "BOUILLOIRE À TEMPÉRATURE RÉGLABLE SENYA", brand: "Senya", store: "Boulanger", category: "Cuisine", price: "29.99" });
    expect(fields.purchase_date).toBeUndefined();
  });
  it("ne transforme pas une rubrique publicitaire en article", () => {
    expect(parseReceipt("Boulanger\nPar Téléphone\nService après vente\nSuivi de commande").name).toBeUndefined();
  });
  it("préfère la date d'achat à la date d'échéance", () => {
    expect(parseReceipt("Échéance 14/03/2028\nDate d'achat 14/03/2026\nBouilloire Senya").purchase_date).toBe("2026-03-14");
  });
  it("écarte une date impossible", () => {
    expect(parseReceipt("Date 31/02/2026\nBouilloire Senya").purchase_date).toBeUndefined();
  });
  it("demande confirmation quand deux dates ont la même priorité", () => {
    expect(parseReceipt("Date 03/03/2026\nDate 04/03/2026").purchase_date).toBeUndefined();
  });
  it("conserve un téléphone réellement acheté", () => {
    expect(parseReceipt("Darty\nTéléphone Samsung Galaxy S24\nTOTAL 499,99").name).toMatch(/Galaxy S24/);
  });
});

describe("catégorie automatique", () => {
  it.each([
    ["Bouilloire Senya", "Cuisine"],
    ["Télévision Samsung", "Électronique"],
    ["Lave-linge Bosch", "Électroménager"],
    ["Vélo électrique", "Mobilité"],
    ["Vélo d’appartement", "Sport"],
    ["Console PlayStation", "Jeux"],
    ["Poussette", "Enfant"],
    ["Guitare", "Musique"],
    ["Fauteuil de bureau", "Bureau"],
    ["Tondeuse", "Maison & jardin"],
  ])("classe %s dans %s", (name, category) => {
    expect(inferProductCategory(name)).toBe(category);
    expect(parseReceipt(name).category).toBe(category);
  });
  it("préfère la catégorie du catalogue à une catégorie générique du scanner", () => {
    expect(resolveReceiptCategory({ name: "Bouilloire Senya", category: "Électroménager" })).toBe("Cuisine");
  });
  it("ne classe pas sans nom ou avec une catégorie inconnue", () => {
    expect(resolveReceiptCategory({ category: "Cuisine" })).toBeUndefined();
    expect(resolveReceiptCategory({ name: "XYZ123", category: "Inconnue" })).toBeUndefined();
  });
});

describe("enrichissement automatique du justificatif", () => {
  it("récupère les références explicites et garanties commerciales", () => {
    const fields = parseReceipt("DARTY\nCASQUE SONY WH-1000XM5\nDate d'achat 02/12/2026\nModèle : WH-1000XM5\nRéférence produit : ABC123\nN° de série : SN555\nÉtat : neuf\nGarantie constructeur : 3 ans\nExtension de garantie : 2 ans\nTOTAL TTC 349,99");
    expect(fields).toMatchObject({ model: "WH-1000XM5", product_reference: "ABC123", serial_number: "SN555", condition: "neuf", constructor_warranty_years: "3", extension_warranty_years: "2", price: "349.99" });
  });
  it("ignore une offre de garantie non souscrite", () => {
    const fields = parseReceipt("Bouilloire Senya\nExtension de garantie : offre 5 ans\nGarantie légale : 2 ans");
    expect(fields.extension_warranty_years).toBeUndefined();
    expect(fields.store_warranty_years).toBeUndefined();
  });
  it("n'attribue pas le total d'une facture multiarticles à un seul objet", () => {
    expect(parseReceipt("DARTY\nTélévision Samsung\nBouilloire Senya\nTOTAL TTC 550,00").price).toBeUndefined();
  });
});

describe("factures multiarticles", () => {
  it("crée des suggestions distinctes avec le prix imprimé de chaque article", () => {
    const rows = parseReceiptItems("DARTY\nFacture N° FA-2026-123\nDate d'achat 02/12/2026\nTélévision Samsung 499,99 €\nBouilloire Senya 29,99 €\nTOTAL TTC 529,98");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: "Télévision Samsung", price: "499.99", category: "Électronique", purchase_date: "2026-12-02", order_number: "FA-2026-123" });
    expect(rows[1]).toMatchObject({ name: "Bouilloire Senya", price: "29.99", category: "Cuisine", store: "Darty" });
  });
  it("ne répartit pas le total quand les prix individuels manquent", () => {
    expect(parseReceiptItems("DARTY\nTélévision Samsung\nBouilloire Senya\nTOTAL 529,98")).toEqual([]);
  });
  it("ne confond pas prix de lot et prix unitaire", () => {
    expect(parseReceiptItems("DARTY\n2 x Bouilloire Senya 59,98\nTélévision Samsung 499,99\nTOTAL 559,97")).toEqual([]);
  });
  it("ne copie pas un numéro de série ou une garantie globale entre articles", () => {
    const rows = parseReceiptItems("DARTY\nTélévision Samsung 499,99\nBouilloire Senya 29,99\nN° de série : SN111\nGarantie constructeur : 3 ans");
    expect(rows).toHaveLength(2);
    expect(rows.every(row => !row.serial_number && !row.constructor_warranty_years)).toBe(true);
  });
  it("ne crée pas d'article à partir d'une publicité ou d'un total", () => {
    expect(parseReceiptItems("BOULANGER\nPar téléphone 09,69\nBouilloire Senya 29,99\nTOTAL 29,99")).toEqual([]);
  });
});

describe("Enseigne et type de tondeuse", () => {
  it("distingue la facture Amazon de l'adresse de livraison", () => {
    const fields = parseReceipt("Facture Amazon.fr\n12 avenue du Général Leclerc\nBraun Tondeuse Homme\nTOTAL 34,90 €");
    expect(fields).toMatchObject({ store: "Amazon", category: "Santé & beauté", brand: "Braun", price: "34.90" });
  });
  it.each([
    ["24 rue du Marechal Leclerc\nAmazon EU S.à r.l.", "Amazon"],
    ["Darty\nGarantie vendeur : 2 ans", "Darty"],
    ["E.Leclerc\nCarte cadeau Amazon", "Leclerc"],
    ["E. Leclerc Toulouse\nTondeuse à gazon", "Leclerc"],
    ["Amazon.fr\nVendu par Darty", "Darty"],
    ["Amazon.fr\nVendu par Boutique Exemple", undefined],
    ["12 rue du Général Leclerc", undefined],
    ["Adresse de livraison : M. Leclerc", undefined],
    ["Début de garantie", undefined],
    ["Facture\nN° de commande 123-4567890-1234567\nASIN : B012345678", "Amazon"],
    ["N° de commande 123-4567890-1234567", undefined],
  ])("identifie l'enseigne de %s", (source, expected) => {
    expect(parseReceipt(source).store).toBe(expected);
  });
  it.each(["Braun Tondeuse Homme", "Tondeuse à barbe", "Tondeuse cheveux", "Tondeuse électrique pour la barbe", "Tondeuse à cheveux pour homme"])("reconnaît %s", name => {
    expect(resolveReceiptCategory({ name, category: "Maison & jardin" })).toBe("Santé & beauté");
  });
  it.each(["Tondeuse à gazon", "Robot tondeuse", "Tondeuse de jardin"])("conserve %s", name => {
    expect(inferProductCategory(name)).toBe("Maison & jardin");
  });
});
