import React from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Text,
} from "@react-email/components";
import type { TemplateEntry } from "./registry";

function FamilyInvitation({ token, deadline }: { token: string; deadline: string }) {
  return (
    <Html lang="fr">
      <Head />
      <Preview>Découvrez l’invitation et choisissez si vous souhaitez rejoindre le foyer.</Preview>
      <Body
        style={{ backgroundColor: "#f8f5ef", fontFamily: "Arial, sans-serif", color: "#202630" }}
      >
        <Container
          style={{
            padding: "32px 24px",
            maxWidth: "520px",
            margin: "24px auto",
            backgroundColor: "#ffffff",
          }}
        >
          <Text style={{ color: "#855514", fontWeight: "bold" }}>Mes Garanties</Text>
          <Heading style={{ fontFamily: "Georgia, serif", fontWeight: "normal" }}>
            Vous êtes invité à rejoindre un foyer
          </Heading>
          <Text>Bonjour,</Text>
          <Text>
            Le propriétaire d’un foyer vous propose de partager le suivi de ses garanties sur Mes
            Garanties. Vos objets personnels et leurs justificatifs resteront privés.
          </Text>
          <Button
            href={`https://mesgaranties.com/invitation/${encodeURIComponent(token)}`}
            style={{
              backgroundColor: "#202630",
              color: "#ffffff",
              borderRadius: "6px",
              padding: "14px 20px",
            }}
          >
            Voir l’invitation
          </Button>
          <Text>
            Connectez-vous ou créez un compte avec l’adresse qui a reçu ce message. Si nécessaire,
            rouvrez ce lien après la connexion. Vous rejoindrez le foyer uniquement en choisissant «
            Rejoindre le foyer ».
          </Text>
          <Text>
            Cette invitation expire le {deadline} (heure de Paris). Ne transférez pas ce lien
            personnel.
          </Text>
          <Text style={{ color: "#555c66" }}>
            Vous n’attendiez pas cette invitation ? Ignorez ce message.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export const template = {
  component: FamilyInvitation,
  subject: "Invitation à rejoindre un foyer sur Mes Garanties",
  displayName: "Invitation au foyer",
  previewData: { token: "exemple", deadline: "15 janvier 2027 à 18 h 00" },
} satisfies TemplateEntry;
