# Evidence — Refonte de la modale Opportunité (saisie / suivi)

Rôle de ce fichier : ancrer la décision dans la réalité. Pas de solution ici, juste ce qu'on sait vraiment.

## Constat technique (code, vérifié le 2026-12-10)

- Une seule modale (`#opportunite-modal-box`) sert à la fois à **saisir** le besoin et à **suivre** les candidatures : 12 champs avec texte d'aide, puis la section « Candidatures » tout en bas.
- Le suivi d'une opportunité ouverte (« Suivre la demande », mode legacy, `openSuiviDemandeLegacy()`) **embarque cette modale entière** sous des cartes d'indicateurs et une frise.
- Candidatures éditées dans un brouillon (`modalCandidatures`) : envois, soutenances, retraits n'existent qu'à l'enregistrement global ; « Gagnée » et « Perdue » enregistrent déjà immédiatement (`markCandidatureWonInModal()` / `markCandidatureLostInModal()`).
- Actions de carte candidat en icônes seules (✓ ✗ ×), couleur porteuse de sens ; champs de date sans libellé ; nombreux styles en ligne.
- Champ « Statut » modifiable à la main alors qu'il se recalcule dès qu'une candidature existe (`recomputeOpportuniteStatus()`).
- Le suivi d'une opportunité **gagnée** (mode groupé) est déjà en lecture seule avec « Modifier » / « Réglages » qui ouvrent une modale puis reviennent (decisions/vue-prestation-macro-micro/).

## Verbatims (conversation du 2026-12-10)

> "il faudra améliorer l'interface de la modal opportunité. mais les fonctions sont là."

> "la modal d'abord. c'est un gros morceau c'est celui qui me donne le moins de satisfaction."

> "les champs sont mal disposés avec des actions qui sont sur-décrites. on ne voit pas où en est l'affaire. les candidats sont noyés en bas. l'idée de base est bonne mais c'est trop dense. et il faut distinguer l'usage qui vaut pour la saisie et l'usage pour le suivi. est-ce que la même modale doit faire les 2. je ne sais pas."

> (organisation) "Deux colonnes"

> (maquette) "c'est ok pour cette version sans le texte « Réception, pas saisie »"

> (suivi de prestation) "le tag « Fin dans 79 j · en cours de placement » est individuel car 2 consultants peuvent être simultanément en mission avec des dates de début et de fin identiques ou différentes, sans parler des pauses et absences"

> "on va démarrer avec cela"

Maquette validée : https://claude.ai/artifact/4XQpgnFgqH6oaKYjYQBPCQ (privée).

### Retour après test de l'étape 1 (2026-12-10)

> "pour moi ça marche bien mais l'indicateur SLA n'est pas au bon endroit, il doit être pour chaque consultant et valable que pour le premier envoi car si une personne n'est pas retenue mais qu'on nous en demande un autre ben du coup c'est plus le même sujet. car dans le 1er temps le client ne nous attend pas forcément, dans le 2e cas oui il nous attend."

> (qui compte ?) "seule Camille compte. on va créer une règle de fou pour tous car ça sera très difficile de dire dans chaque opportunité à quel niveau de chaque demande on s'adresse. imagine 2 profils poussés en même temps, ils ont le même SLA. mais si on peut en pousser un autre en plus genre 2 heures après ben on a fait le job mais ruiné le SLA avec une donnée qui est nouvelle. même chose avec un remplacement."

> (emplacement) "pourquoi l'indicateur est dans le coin en haut à droite ? je croyais […] que les indicateurs étaient en bas de modale" → bande « Indicateurs de l'opportunité » en bas : oui. SLA remplacement : plus tard.

### Étape 2 — suivi de prestation (2026-12-10)

> "ok maintenant la page prestation. que peut-on faire de mieux avec l'interface pour que cela soit aussi pertinent et homogène que la partie opportunité ?" → maquette (sections 3 et 4) validée : "ok".

Constat technique : une pause était jusqu'ici un **réglage de toute la prestation** (« Réglages de la prestation » fusionnait les pauses de tous les consultants puis les réécrivait sur chacun ; non supprimable depuis la fiche individuelle).

> (une pause client concerne-t-elle toute la prestation ou un seul consultant ?) → "Par consultant"

## Hypothèses non vérifiées

1. La saisie du besoin est rare (création, correction) ; le suivi des candidats est quotidien — d'où deux écrans.
2. Enregistrer chaque action de suivi immédiatement évite les pertes de saisie et correspond mieux à un usage au fil de l'eau.
3. Sans brouillon, une erreur (envoi saisi par erreur) se corrige par une suppression explicite dans le détail du candidat.
