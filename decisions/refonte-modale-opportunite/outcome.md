# Outcome — Refonte de la modale Opportunité

Rôle de ce fichier : ce qui a été livré. Voir [evidence.md](evidence.md) et [options.md](options.md).

## Étape 1 — saisie + suivi d'opportunité (2026-12-10)

**Saisie — modale « Le besoin »** ([index.html](../../index.html))
- Trois blocs : La demande (réception, client, service) · Le profil (titre, nature, commercial) · Calendrier et tarif (début, fin, limite d'UO, TJM, taux d'occupation). Textes d'aide réduits à « Obligatoire ».
- Plus de section Candidatures ni de champ Statut. Le statut est conservé en édition, « ouvert » à la création.
- Bouton « Enregistrer et suivre » à la création : ouvre directement le suivi.

**Suivi — « Suivre la demande », mode opportunité** ([main.js](../../main.js), `renderOppFollow()`)
- En-tête : client · profil (titre de l'overlay), réception, commercial, nature, statut, étiquette SLA réactivité (tenu / dépassé / temps restant / aucun envoi après 4 h).
- Colonne gauche : le besoin en lecture, « Modifier le besoin » (rouvre la saisie puis revient au suivi), « Marquer l'opportunité perdue » / « Rouvrir » quand aucun candidat ne détermine le statut.
- Colonne droite : un panneau par candidat — avatar à la couleur du consultant, étiquette (CV à envoyer, En attente, Gagnée, Perdue), avancement Envoi → Soutenance → Décision, mini-formulaires libellés (envoi : date + heure pré-remplies ; soutenance : date + résultat), détail avec « Supprimer », actions en texte clair (Retirer, Perdue, Gagnée, Remettre en attente, Voir la prestation).
- **Chaque action est enregistrée immédiatement** (`oppFollowCommit()`), plus de brouillon `modalCandidatures` ni de bouton Enregistrer : seul « Fermer », qui revient au mode groupé si on venait de « Voir l'opportunité d'origine ».
- « Gagnée » : même flux qu'avant (fiche Prestation pré-remplie, candidature gagnée à l'enregistrement).

**Retiré** : 10 fonctions de l'ancienne édition imbriquée (`renderOpportuniteCandidatures()`, `*InModal()`), l'embarquement de `#opportunite-modal-box` dans le suivi (`sd-opp-slot`).

**Styles** : `styles/organisms/modal.css` (`.form-section-title`, `.of-*`), `.visually-hidden` dans `styles/utilities.css`.

## Ajustement après test (2026-12-10)

- SLA réactivité : **seul le tout premier envoi de l'opportunité compte** (`oppFirstPush()`). L'étiquette SLA quitte l'en-tête : elle est sur la carte du candidat qui porte ce 1er envoi (délai affiché sur son étape Envoi uniquement) ; tant qu'aucun envoi n'est parti, l'alerte « Reçue il y a … » est à côté de « Candidats ».
- Nouvelle bande **« Indicateurs de l'opportunité »** en bas du suivi : réactivité (SLA), envois de CV/book, soutenances (validées / refusées), délai envoi → 1re soutenance.
- L'indicateur des Statistiques mesurait déjà le 1er envoi par opportunité : conforme, règle précisée dans INDICATEURS.md. SLA remplacement noté pour plus tard.
- Bac à sable : avec un 2e candidat poussé 2 h après le 1er, seules la carte du 1er candidat et la bande portent le SLA.

## Vérification

- `node --check main.js` : syntaxe valide.
- Bac à sable Node sur les données de démo : rendu de l'en-tête, du besoin et d'une carte candidat ; ajout d'un envoi horodaté ; Perdue → opportunité perdue ; Remettre en attente → opportunité rouverte ; alerte SLA sur une opportunité sans envoi reçue il y a 6 h.
- **Non vérifié dans le navigateur** au moment de l'écrit.

## Reste à faire

- Nettoyage : `renderSuiviDemandeKpis()`, `renderSuiviDemandeTimeline()`, `computeDelaiReponse()` et la variable `modalCandidatures` ne servent plus au suivi d'opportunité (ancien mode legacy) ; à retirer après vérification qu'aucun autre chemin ne les appelle.
- Étape 2 : suivi de prestation sur le même gabarit (états de fin, relais, pause, absences **par consultant**), actions rapides.
