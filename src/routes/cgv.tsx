import { createFileRoute, Link } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import { INDIVIDUAL_PLANS, PRO_PLANS, formatEuro } from "@/lib/plans";
import { SUPPORT_EMAIL } from "@/lib/support";

export const Route = createFileRoute("/cgv")({
  head: () => ({
    meta: [{ title: "CGV des abonnements Apple en France — Mes Garanties" }],
  }),
  component: AppleTerms,
});

export function AppleTerms() {
  return (
    <LegalPage
      title="Conditions de vente des abonnements Apple en France"
      updatedAt="16 décembre 2026"
    >
      <p className="rounded-lg border p-4">
        Projet avant ouverture des ventes. Les achats de démonstration ne
        donnent lieu à aucun débit réel.
      </p>
      <p>
        <Link className="underline" to="/tarifs">
          Retour aux tarifs
        </Link>
      </p>
      <h2>1. Qui fournit le service et qui gère l’achat</h2>
      <p>
        Florent Foulquier, entrepreneur individuel, SIREN 801 401 613, fournit
        le service Mes Garanties. Retrouvez son adresse dans les{" "}
        <a className="underline" href="/mentions-legales">
          mentions légales
        </a>
        . Pour toute question, contactez{" "}
        <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>
          {SUPPORT_EMAIL}
        </a>{" "}
        ou utilisez la page{" "}
        <a className="underline" href="/aide">
          Assistance
        </a>
        .
      </p>
      <p>
        En France, pour les achats intégrés facturés par l’App Store, vérifiez
        l’identité du commerçant sur la confirmation d’achat et le reçu. Lorsque
        Apple Distribution International Ltd. est le commerçant, Apple encaisse
        le prix et délivre le reçu. L’éditeur fournit la licence et répond du
        fonctionnement de Mes Garanties.{" "}
        <a
          className="underline"
          href="https://www.apple.com/fr/legal/internet-services/itunes/fr/terms.html"
        >
          Conditions Apple
        </a>
      </p>
      <h2>2. Prix et fonctionnalités</h2>
      <ul>
        {[...INDIVIDUAL_PLANS, ...PRO_PLANS].map((plan) => (
          <li key={plan.name}>
            <strong>{plan.name}</strong> —{" "}
            {plan.monthly && plan.yearly
              ? formatEuro(plan.monthly) +
                " par mois ou " +
                formatEuro(plan.yearly) +
                " par an"
              : "0 €"}
            . {plan.items.join(", ")}.
          </li>
        ))}
      </ul>
      <p>
        Le partage Famille utilise les invitations au foyer Mes Garanties. Il
        est indépendant du partage familial Apple.
      </p>
      <p>
        Les montants sont les prix finaux français, taxes applicables comprises.
        Le mensuel est facturé une fois par mois. L’annuel est facturé en un
        seul paiement pour l’année. Le prix total et la périodicité s’affichent
        avant la confirmation. Le forfait gratuit est accessible sans
        souscription payante.
      </p>
      <p>
        <strong>Compatibilité et accès.</strong> Mes Garanties fonctionne sur le
        Web et dans l’application iOS. Avant de souscrire, vérifiez la
        compatibilité de la version proposée avec votre appareil dans sa
        boutique. Une connexion Internet et un compte Mes Garanties sont
        nécessaires pour synchroniser les données, accéder aux justificatifs en
        ligne et vérifier un abonnement. La prise de vue nécessite
        l’autorisation d’utiliser la caméra. Vous pouvez aussi sélectionner un
        fichier existant. Les exports PDF se lisent dans un lecteur PDF et les
        exports ZIP de Titane Pro dans un logiciel de décompression.
      </p>
      <h2>3. Souscription, renouvellement et changement</h2>
      <p>
        Connectez-vous avec le compte propriétaire du foyer. Choisissez une
        formule et une durée, puis confirmez l’achat dans votre boutique. Le
        compte Mes Garanties et le foyer associé vous permettent d’utiliser les
        droits vérifiés auprès de la boutique. Conservez le reçu et la référence
        de commande. L’abonnement se renouvelle pour une nouvelle période de
        même durée, sauf résiliation dans le délai indiqué lors de l’achat. Pour
        les contrats soumis à la tacite reconduction, les conditions
        d’information, les droits en cas d’absence de rappel et les modalités de
        remboursement figurent dans l’annexe « Reconduction et résiliation »
        ci-dessous. Vous pouvez consulter l’échéance et le renouvellement dans
        votre compte Apple.
      </p>
      <p>
        Pour changer de durée ou de formule, ouvrez la gestion de l’abonnement
        dans le canal d’achat. Vérifiez la date d’effet et les éventuels
        ajustements de prix affichés avant de confirmer. Si vous changez
        d’appareil, utilisez d’abord le compte Mes Garanties qui détient les
        droits. Si un paiement est en attente ou un droit mal affiché, contactez
        l’assistance en indiquant la boutique et la référence de commande.
        N’envoyez aucun mot de passe ni numéro de carte.
      </p>
      <h2>4. Résiliation, restauration et remboursement</h2>
      <p>
        Sur iPhone ou iPad, ouvrez{" "}
        <strong>
          Réglages → votre compte Apple → Abonnements → Mes Garanties
        </strong>
        .{" "}
        <a
          className="underline"
          href="https://apps.apple.com/account/subscriptions"
        >
          Gérer ou résilier mon abonnement Apple
        </a>
        . Suivez la confirmation de la boutique et relevez la date de fin. Après
        un arrêt du renouvellement, l’accès payé se poursuit normalement jusqu’à
        l’échéance déjà réglée. Un remboursement ou une révocation peut modifier
        cette date.
      </p>
      <p>
        Pour récupérer un droit déjà payé, reconnectez le compte Mes Garanties
        rattaché à l’achat et utilisez la restauration depuis l’appareil et le
        compte de la boutique d’origine. Aucune nouvelle commande n’est
        nécessaire. La suppression du compte applicatif et la désinstallation
        laissent le renouvellement à gérer dans la boutique.
      </p>
      <p>
        Vous pouvez demander un remboursement dans l’historique des achats
        Apple. Une demande liée à un défaut du service peut aussi être adressée
        à Mes Garanties. Les garanties légales et le droit de rétractation
        restent applicables dans leurs conditions propres.{" "}
        <a className="underline" href="https://reportaproblem.apple.com/">
          Assistance Apple
        </a>
      </p>
      <h2>5. Rétractation des consommateurs</h2>
      <p>
        Pour un abonnement de service numérique souscrit à distance, vous
        disposez en principe de quatorze jours à compter de la conclusion du
        contrat pour vous rétracter, sans donner de motif. Si vous avez
        expressément demandé le démarrage du service pendant ce délai, un
        montant proportionnel à la prestation déjà fournie peut être dû lorsque
        les conditions légales sont réunies. L’ouverture du compte ou le simple
        accès au service ne suffit pas à supprimer ce droit.
      </p>
      <p>
        Pour un achat Apple, consultez la{" "}
        <a
          className="underline"
          href="https://www.apple.com/legal/internet-services/itunes/fr/rightofwithdrawal-fr.pdf"
        >
          procédure et le formulaire de rétractation Apple
        </a>
        . Vous pouvez aussi envoyer une déclaration dénuée d’ambiguïté au
        professionnel concerné avant l’expiration du délai. Conservez votre
        confirmation. En cas de difficulté, contactez Mes Garanties avec votre
        référence de commande. Lorsqu’un remboursement est dû au titre de la
        rétractation, il intervient dans les quatorze jours suivant la
        notification, avec le moyen de paiement initial, sauf autre moyen
        accepté expressément et sans frais.
      </p>
      <p>
        <strong>Modèle facultatif pour un message ou un courrier</strong>
      </p>
      <p>
        À l’attention de [professionnel et coordonnées indiqués sur le reçu ou
        la notice de rétractation]. Je souhaite me rétracter de mon abonnement
        Mes Garanties [formule], souscrit le [date] sur [boutique]. Référence de
        commande si disponible [référence]. Nom et prénom [nom]. Adresse
        [adresse]. Date [date]. Signature pour un envoi papier.
      </p>
      <h2>6. Garantie légale du service numérique</h2>
      <p>
        Pour signaler un défaut du service, indiquez la fonctionnalité concernée
        et votre formule à{" "}
        <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>
          {SUPPORT_EMAIL}
        </a>
        , ou écrivez à l’adresse de l’éditeur. Les droits ci-dessous concernent
        le fonctionnement de Mes Garanties. Les garanties des biens enregistrés
        dans l’application s’exercent auprès du professionnel responsable de ces
        biens.
      </p>
      <section className="space-y-3 rounded-lg border p-4">
        <p>
          <strong>
            Garantie légale du service numérique fourni en continu
          </strong>
        </p>
        <p>
          Le consommateur a droit à la mise en œuvre de la garantie légale de
          conformité en cas d'apparition d'un défaut de conformité durant un
          délai d’un mois pour l’abonnement mensuel ou un an pour l’abonnement
          annuel, y compris chaque période renouvelée, à compter de la
          fourniture du contenu numérique ou du service numérique. Durant ce
          délai, le consommateur n'est tenu d'établir que l'existence du défaut
          de conformité et non la date d'apparition de celui-ci.
        </p>
        <p>
          La garantie légale de conformité emporte obligation de fournir toutes
          les mises à jour nécessaires au maintien de la conformité du contenu
          numérique ou du service numérique durant un mois pour l’abonnement
          mensuel ou un an pour l’abonnement annuel, y compris chaque période
          renouvelée.
        </p>
        <p>
          La garantie légale de conformité donne au consommateur droit à la mise
          en conformité du contenu numérique ou du service numérique sans retard
          injustifié suivant sa demande, sans frais et sans inconvénient majeur
          pour lui.
        </p>
        <p>
          Le consommateur peut obtenir une réduction du prix en conservant le
          contenu numérique ou le service numérique, ou il peut mettre fin au
          contrat en se faisant rembourser intégralement contre renoncement au
          contenu numérique ou au service numérique, si :
        </p>
        <p>
          1° Le professionnel refuse de mettre le contenu numérique ou le
          service numérique en conformité ;
        </p>
        <p>
          2° La mise en conformité du contenu numérique ou du service numérique
          est retardée de manière injustifiée ;
        </p>
        <p>
          3° La mise en conformité du contenu numérique ou du service numérique
          ne peut intervenir sans frais imposés au consommateur ;
        </p>
        <p>
          4° La mise en conformité du contenu numérique ou du service numérique
          occasionne un inconvénient majeur pour le consommateur ;
        </p>
        <p>
          5° La non-conformité du contenu numérique ou du service numérique
          persiste en dépit de la tentative de mise en conformité du
          professionnel restée infructueuse.
        </p>
        <p>
          Le consommateur a également droit à une réduction du prix ou à la
          résolution du contrat lorsque le défaut de conformité est si grave
          qu'il justifie que la réduction du prix ou la résolution du contrat
          soit immédiate. Le consommateur n'est alors pas tenu de demander la
          mise en conformité du contenu numérique ou du service numérique au
          préalable.
        </p>
        <p>
          Dans les cas où le défaut de conformité est mineur, le consommateur
          n'a droit à l'annulation du contrat que si le contrat ne prévoit pas
          le paiement d'un prix.
        </p>
        <p>
          Toute période d'indisponibilité du contenu numérique ou du service
          numérique en vue de sa remise en conformité suspend la garantie qui
          restait à courir jusqu'à la fourniture du contenu numérique ou du
          service numérique de nouveau conforme.
        </p>
        <p>
          Ces droits résultent de l'application des articles L. 224-25-1 à L.
          224-25-31 du code de la consommation.
        </p>
        <p>
          Le professionnel qui fait obstacle de mauvaise foi à la mise en œuvre
          de la garantie légale de conformité encourt une amende civile d'un
          montant maximal de 300 000 euros, qui peut être porté jusqu'à 10 % du
          chiffre d'affaires moyen annuel (article L. 242-18-1 du code de la
          consommation).
        </p>
        <p>
          Le consommateur bénéficie également de la garantie légale des vices
          cachés en application des articles 1641 à 1649 du code civil, pendant
          une durée de deux ans à compter de la découverte du défaut. Cette
          garantie donne droit à une réduction de prix si le contenu numérique
          ou le service numérique est conservé, ou à un remboursement intégral
          contre renonciation au contenu numérique ou au service numérique.
        </p>
      </section>
      <p>
        <a
          className="underline"
          href="https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000045981322"
        >
          Code de la consommation, modèle de l’article D. 211-4
        </a>
      </p>
      <h2>7. Réclamation et médiation</h2>
      <p>
        Adressez votre réclamation écrite à{" "}
        <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>
          {SUPPORT_EMAIL}
        </a>{" "}
        ou à l’adresse professionnelle de l’éditeur. Le recours à la médiation
        est facultatif. Vous gardez la possibilité de saisir les juridictions
        compétentes. Le droit français s’applique sous réserve des protections
        impératives dont bénéficie le consommateur.
      </p>
      <p>
        Les coordonnées du médiateur de la consommation seront précisées avant
        l’ouverture des ventes.
      </p>
      <h2>8. Utilisation de Titane Pro</h2>
      <p>
        Titane Pro s’adresse aux utilisateurs qui suivent leur matériel dans le
        cadre de leur activité professionnelle. Le prix, la périodicité et les
        possibilités de gestion en boutique figurent ci-dessus. Conservez le
        justificatif émis par la boutique et utilisez ses paramètres de
        facturation pour renseigner vos coordonnées professionnelles lorsque
        l’option est disponible. L’export ZIP des factures concerne les pièces
        que vous classez dans Mes Garanties. La qualité de consommateur dépend
        du but dans lequel l’acheteur a agi. Les droits impératifs qui lui sont
        applicables sont préservés.
      </p>
      <h2>Annexe aux CGV — Reconduction et résiliation</h2>
      <p>
        Reproduction des dispositions prévues par l’article L. 215-4 du Code de
        la consommation, pour les contrats entrant dans leur champ
        d’application.
      </p>
      <p>
        <strong>Article L. 215-1</strong>
      </p>
      <p>
        Pour les contrats de prestations de services conclus pour une durée
        déterminée avec une clause de reconduction tacite, le professionnel
        prestataire de services informe le consommateur par écrit, par lettre
        nominative ou courrier électronique dédiés, au plus tôt trois mois et au
        plus tard un mois avant le terme de la période autorisant le rejet de la
        reconduction, de la possibilité de ne pas reconduire le contrat qu'il a
        conclu avec une clause de reconduction tacite. Cette information,
        délivrée dans des termes clairs et compréhensibles, mentionne, dans un
        encadré apparent, la date limite de non-reconduction.
      </p>
      <p>
        Lorsque cette information ne lui a pas été adressée conformément aux
        dispositions du premier alinéa, le consommateur peut mettre gratuitement
        un terme au contrat, à tout moment à compter de la date de reconduction.
      </p>
      <p>
        Les avances effectuées après la dernière date de reconduction ou,
        s'agissant des contrats à durée indéterminée, après la date de
        transformation du contrat initial à durée déterminée, sont dans ce cas
        remboursées dans un délai de trente jours à compter de la date de
        résiliation, déduction faite des sommes correspondant, jusqu'à celle-ci,
        à l'exécution du contrat.
      </p>
      <p>
        Les dispositions du présent article s'appliquent sans préjudice de
        celles qui soumettent légalement certains contrats à des règles
        particulières en ce qui concerne l'information du consommateur.
      </p>
      <p>
        Par exception au premier alinéa du présent article, pour les contrats de
        fourniture de service de télévision au sens de l'article 2 de la loi n°
        86-1067 du 30 septembre 1986 relative à la liberté de communication et
        pour les contrats de fourniture de services de médias audiovisuels à la
        demande, le consommateur peut mettre gratuitement un terme au contrat, à
        tout moment à compter de la première reconduction, dès lors qu'il change
        de domicile ou que son foyer fiscal évolue.
      </p>
      <p>
        <strong>Article L. 215-1-1</strong>
      </p>
      <p>
        Lorsqu'un contrat a été conclu par voie électronique ou a été conclu par
        un autre moyen et que le professionnel, au jour de la résiliation par le
        consommateur, offre au consommateur la possibilité de conclure des
        contrats par voie électronique, la résiliation est rendue possible selon
        cette modalité.
      </p>
      <p>
        A cet effet, le professionnel met à la disposition du consommateur une
        fonctionnalité gratuite permettant d'accomplir, par voie électronique,
        la notification et les démarches nécessaires à la résiliation du
        contrat. Lorsque le consommateur notifie la résiliation du contrat, le
        professionnel lui confirme la réception de la notification et l'informe,
        sur un support durable et dans des délais raisonnables, de la date à
        laquelle le contrat prend fin et des effets de la résiliation.
      </p>
      <p>
        Un décret fixe notamment les modalités techniques de nature à garantir
        une identification du consommateur et un accès facile, direct et
        permanent à la fonctionnalité mentionnée au deuxième alinéa, telles que
        ses modalités de présentation et d'utilisation. Il détermine les
        informations devant être fournies par le consommateur.
      </p>
      <p>
        <strong>Article L. 215-2</strong>
      </p>
      <p>
        Les dispositions du présent chapitre, à l'exception de l'article L.
        215-1-1, ne sont pas applicables aux exploitants des services d'eau
        potable et d'assainissement.
      </p>
      <p>
        <strong>Article L. 215-3</strong>
      </p>
      <p>
        Les dispositions du présent chapitre sont également applicables aux
        contrats conclus entre des professionnels et des non-professionnels.
      </p>
      <p>
        <strong>Article L. 241-3</strong>
      </p>
      <p>
        Lorsque le professionnel n'a pas procédé au remboursement dans les
        conditions prévues à l'article L. 215-1, les sommes dues sont
        productives d'intérêts au taux légal.
      </p>
      <p>
        Source des textes réglementaires et législatifs reproduits dans ces
        CGV : DILA, base LEGI, Légifrance. Périodes de fourniture adaptées pour
        l’encadré D. 211-4.{" "}
        <a
          className="underline"
          href="https://www.data.gouv.fr/datasets/legi-codes-lois-et-reglements-consolides"
        >
          Données juridiques ouvertes
        </a>{" "}
        ·{" "}
        <a
          className="underline"
          href="https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006069565/LEGISCTA000046194160/"
        >
          Reconduction et résiliation
        </a>
      </p>
    </LegalPage>
  );
}
