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

## Étape 2A — suivi de prestation (2026-12-10)

- « Suivre la demande », mode groupé : même gabarit que l'opportunité (`renderPrestFollow()`), même largeur (fin du plein écran). En-tête = titre client · service, sous-ligne (nature, commercial, opportunité d'origine) et **répartition** des consultants (en cours / en pause / à venir / terminés). Colonne gauche « La prestation » en lecture (client, nature, commercial, période « selon le consultant », limite d'UO) + « Réglages de la prestation » + « Voir l'opportunité d'origine ».
- Une carte par consultant (remplace le tableau « Consultants staffés ») : avatar à sa couleur, profil · tarif, statut, **étiquette fin + relais** (relais assuré / en placement / sans relais dans les 3 mois — lien avec le SLA intercontrat), avancement Démarrage → En mission (jour X sur Y, absences, pauses) ou Pause client → Fin prévue / prolongée / sortie anticipée.
- **Actions rapides enregistrées immédiatement** : Prolonger, Mettre en pause, Reprendre, Sortie anticipée (mini-formulaires libellés, mêmes contrôles de dates que la fiche) ; « Modifier la mission » ouvre la fiche Prestation.
- Indicateurs, graphiques et chronologie du mode groupé : conservés en bas, titre « Indicateurs de la prestation ».
- **Pauses par consultant** (décision de l'utilisatrice) : `missionEvents[].scope = 'consultant'` pour une pause posée depuis la carte ou la fiche d'un consultant. « Réglages de la prestation » ne lit et ne réécrit que les pauses communes (sans `scope`), les pauses individuelles sont préservées. Une pause commune se reprend dans les Réglages ; une pause individuelle depuis la carte ou la fiche (où elle devient supprimable). README mis à jour.
- Vérification : `node --check` OK ; bac à sable sur la démo (2 consultants) — prolongation, pause individuelle (l'autre consultant reste en cours), enregistrement des Réglages avec une pause commune (pause individuelle conservée, non recopiée), reprise, refus d'une sortie anticipée après la fin. **Non vérifié dans le navigateur.**
- Non construit : bouton « Ajouter un consultant » dans le suivi (n'existait pas auparavant).

## Journal à la place de la frise (2026-12-10)

Constat de l'utilisatrice : « la chronologie de l'opportunité et des prestations sont différentes […] ça fait plusieurs fois qu'on essaie sans arriver à quelque chose de satisfaisant pour la vue en frise ». Analyse : la frise mélangeait trois besoins (ordre des événements, qui est concerné, durées). Séparés : avancement = barre de chaque carte ; ordre = **journal** ; périodes = **Gantt**. Maquette validée : « le journal avec les filtres c'est parfait ».

- `journalHtml()` / `renderJournal()` : même composant dans les deux suivis — liste datée du plus récent au plus ancien, groupée « À venir » puis par mois, type écrit en clair, personne, détail court, **filtre par personne** (bouton segmenté), lignes « toute la demande » toujours visibles. Bouton « Voir dans le Gantt » (vue par client ; pas encore de filtre sur un seul client dans le Gantt).
- Opportunité : demande reçue, envois (le 1er porte son SLA), soutenances. Prestation : le même avant-gain (opportunités d'origine, candidats non retenus filtrables) + démarrages, absences, pauses (individuelle / commune, une seule ligne pour une pause commune) et reprises, fins (prévue, prolongée avec fin initiale en rappel, sortie anticipée).
- Seuls des événements réellement datés : la date de **décision** d'une prolongation, d'un gain ou d'une perte n'est pas enregistrée — affichage à la date d'effet.
- Correctif : l'opportunité d'origine d'une prestation est retrouvée par `opportuniteId` **ou** par la candidature gagnée (`prestationId`) — `prestOriginOpp()` ; avant, une prestation de la démo apparaissait « créée directement ».
- Vérification : `node --check` OK ; bac à sable sur la démo (journal complet de la prestation AXA, journal Renault). **Non vérifié dans le navigateur.**

## Ajustements après test du journal (2026-12-10)

- **Lien d'action dans le journal** : une opportunité sans date de réception affiche « Demande saisie · date de réception inconnue, réactivité non mesurée » + lien « Renseigner la réception » (`journalEditReception()`), qui ouvre le besoin le curseur dans « Demande reçue le ».
- **Fonds du suivi, mêmes règles que les pages** : corps sur `--bg`, colonne de gauche sans carte et fixe au défilement (`.of-side`), cœur à droite en cartes blanches (`.of-main` : candidats/consultants, indicateurs, journal). Le suivi de prestation remplit trois zones (`sd-prest-head`, `sd-prest-side`, `sd-prest-cards`) pour que indicateurs, graphiques et journal soient dans la même colonne.
- **Doublons retirés du suivi de prestation** : cartes « Nature & statut », « Durée » (jours restants repris sous « Période ») et « Staffing ».
- **Délai de réponse client** (KPI, INDICATEURS.md) : nouvelles dates `soutenances[].requestedAt` / `decidedAt` et `candidatures.refusedAt`, saisies dans « Ajouter une soutenance », « Saisir le résultat » (nouveau) et « Perdue » (mini-formulaire « Refus reçu le ») ; contrôles de cohérence des dates ; « sans réponse depuis X j » sur la carte ; nouvelles lignes du journal. `computeGroupDelaiReponse()` remplacé par `clientDelais()` / `clientDelaisCard()`.
- Suite : bandeaux harmonisés avec l'Accueil, voir [decisions/accueil-statistiques/](../accueil-statistiques/).

## Reste à faire

- Nettoyage : `renderSuiviDemandeKpis()`, `renderSuiviDemandeTimeline()`, `computeDelaiReponse()` et la variable `modalCandidatures` ne servent plus au suivi d'opportunité (ancien mode legacy) ; à retirer après vérification qu'aucun autre chemin ne les appelle.
- Étape 2B : fiche Prestation allégée (« La mission », « Le tarif », historique de la mission en lecture avec « Supprimer »).
- Nettoyage : `renderSuiviDemandeGroupStaffing()`, `buildStaffingTableHtml()`, `renderSuiviDemandeGroupOppLinks()`, `renderSuiviDemandeGroupTimeline()` (frise) et l'ancien mode legacy (`renderSuiviDemandeKpis()`, `renderSuiviDemandeTimeline()`, `computeDelaiReponse()`, `modalCandidatures`) ne sont plus appelés par les suivis.
- Gantt : filtre sur un seul client, pour que « Voir dans le Gantt » ouvre directement la bonne ligne.
