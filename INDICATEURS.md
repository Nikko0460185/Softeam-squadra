# Indicateurs SQUADRA — référentiel SLA / KPI / XLA

Référentiel vivant des indicateurs affichés sur l'**Accueil** (ex-Statistiques, [main.js](main.js) `buildIndicateurs()` et `buildAccueil()`) et dans les bandeaux des suivis. Chaque carte de l'écran porte l'étiquette de sa famille. Toute création, modification ou suppression d'indicateur se reporte ici.

Décisions et historique : [decisions/indicateurs-commerciaux/](decisions/indicateurs-commerciaux/).

## Les trois familles

| Famille | Ce qu'elle mesure | Forme |
|---|---|---|
| **SLA** — engagement de service | Ce que l'équipe s'engage à tenir | Un seuil ; on mesure la part de cas qui le respectent |
| **KPI** — performance | La santé de l'activité | Une valeur suivie dans le temps, sans seuil d'engagement |
| **XLA** — expérience | Comment clients et consultants vivent le service | Mesurée par les **comportements** observés, jamais par des notes (décision du 2026-12-10 : « ce n'est pas le lieu ») |

## Règles communes

- **Périmètre** : mêmes filtres que le reste des Statistiques — consultant sélectionné dans la colonne de gauche, portefeuille du commercial connecté.
- **Fenêtre par défaut** : 12 derniers mois glissants. Exceptions indiquées sur la fiche (intercontrat : année civile en cours).
- **Date de référence d'une opportunité** : `receivedAt` (réception de la demande) si renseignée, sinon `createdAt` (saisie).
- **Missions facturées** : `nature` = `mission` ou `forfait`. Un projet interne n'est pas facturé.
- **Pas de valeur inventée** : une donnée manquante exclut le cas du calcul, et le nombre d'exclusions est affiché.

---

## SLA — Engagements de service

### Réactivité — réception → 1er envoi
- **Définition** : délai entre la réception de la demande client et le **tout premier envoi de CV/book de l'opportunité**, c'est-à-dire celui du premier candidat poussé.
- **Règle (2026-12-10)** : seul ce premier envoi compte. Un 2e profil poussé plus tard, un renvoi ou un remplacement après refus montrent que le travail est fait, mais n'entrent pas dans le SLA : ce sont d'autres situations (dans un remplacement, le client attend). Deux profils poussés en même temps ont le même délai.
- **Affichage** : dans « Suivre la demande », l'étiquette SLA est sur la carte du candidat qui porte ce premier envoi, et dans la bande « Indicateurs de l'opportunité » ; tant qu'aucun envoi n'est parti, l'alerte « Reçue il y a … » est à côté de « Candidats ».
- **Seuil** : **< 4 h** (objectif) ; **≤ 1 h 30** (idéal).
- **Calcul** : heures **calendaires** (nuits et week-ends comptent : vendredi 17 h → lundi 9 h = 64 h, objectif raté). Affiche la part ≤ 1 h 30 / 1 h 30 à 4 h / plus de 4 h, la part dans l'objectif et le délai médian.
- **Fenêtre** : 12 mois.
- **Données** : `opportunites.receivedAt` ; `candidatures.bookPushes[].date` + `.time`.
- **Exclusions** : opportunité sans `receivedAt`, ou envoi sans heure (saisies antérieures à ces champs).

### Demandes en retard
- **Définition** : alerte du SLA Réactivité — opportunités **ouvertes**, reçues depuis plus de 4 h, sans **aucun** envoi.
- **Données** : `opportunites.status`, `receivedAt` ; `bookPushes`.

### Taux d'intercontrat
- **Définition** : part du temps de présence des consultants passée sans mission facturée.
- **Seuil** : objectif **0 %**, tolérance **≤ 3 %** par an. États affichés : objectif atteint / dans la tolérance / hors tolérance.
- **Calcul** : jours ouvrés sans mission facturée ÷ jours ouvrés de présence dans l'effectif. Comptent comme intercontrat : aucun engagement, **projet interne**, **pause client** (`missionEvents` type `pause`). Les absences (`consultants.absences`) sont retirées du calcul (demi-journée = 0,5).
- **Fenêtre** : **année civile en cours** (1er janvier → aujourd'hui), entre `dateEntree` et `dateSortie` de chaque consultant.

### Intercontrat à venir
- **Définition** : vue d'anticipation du SLA Intercontrat — consultants dont la mission en cours se termine **dans les 3 mois**.
- **États** : **couvert** (une autre mission prend le relais) ; **en cours de placement** (au moins une candidature en attente) ; **sans solution**.
- **Exclus** : consultant qui quitte l'entreprise à cette date ou avant.

---

## KPI — Performance

### Opportunités par mois
- **Définition** : nombre de demandes reçues, mois par mois, pour repérer les **pics de demande**.
- **Calcul** : graphique des 12 derniers mois (le mois de pic est signalé) ; totaux de l'année en cours et de l'année précédente ; opportunités ouvertes aujourd'hui.

### Commerciaux les plus actifs
- **Définition** : classement des commerciaux par **nombre d'opportunités** sur 12 mois.
- **Attribution** : commercial attaché (`commercialId`), sinon propriétaire du portefeuille client, sinon « Non attribué ».

### Clients les plus actifs
- **Définition** : top 5 des clients par demandes + missions démarrées sur 12 mois.

### Missions
- **Définition** : missions en cours aujourd'hui (détail mission / forfait / projet interne) et missions démarrées sur 12 mois.

### Durée moyenne des missions
- **Définition** : durée moyenne des missions facturées **terminées**, en mois.
- **Calcul** : quatre valeurs — prévue au départ (`endDate` initiale) ; réelle (fin effective, renouvellements et sorties anticipées compris) ; missions renouvelées ; missions jamais renouvelées.

### Nature des profils demandés
- **Définition** : répartition des demandes par titre de profil (top 6) et par nature (mission, forfait, projet interne, non renseignée), sur 12 mois.
- **Limite** : `titre` est un texte libre — « PO » et « Product Owner » comptent comme deux profils. Une liste fermée de profils réglerait ce point.

### Délai de réponse client
- **Définition (2026-12-10)** : le temps que **le client** prend à chaque étape. À ne pas confondre avec la Réactivité, qui mesure l'équipe commerciale en heures : ici on compte en **jours calendaires**, car le client prend toujours son temps. Pas de seuil : c'est un KPI.
- **Trois délais**, en moyenne :
  - **Envoi → réponse** : du **1er envoi de chaque candidat** à la réponse du client, c'est-à-dire la demande de soutenance (`soutenances[].requestedAt` de la 1re soutenance) ou, sans soutenance, le refus (`candidatures.refusedAt`). Les envois suivants d'un même candidat sont des relances : ils ne comptent pas.
  - **Soutenance → décision** : du jour de la soutenance au jour où le client rend son résultat (`soutenances[].decidedAt`).
  - **Décision → démarrage** : de la soutenance validée (`decidedAt`) au démarrage de la mission (`prestations.startDate`).
- **Affichage** : bande « Indicateurs » des deux suivis (opportunité ; prestation, sur ses opportunités d'origine). Sur la carte d'un candidat sans réponse : « sans réponse depuis X j », pour relancer.
- **Exclusions** : envois, soutenances et refus saisis avant ces champs (dates absentes). Le nombre de cas mesurés est affiché.

### Entonnoir de conversion
- **Définition** : demandes reçues → CV/book envoyé → soutenance → gagnées, avec le taux de passage à chaque étape.
- **Compléments** : réussite en soutenance (validées ÷ soutenances avec résultat) ; taux de gain (gagnées ÷ affaires closes, gagnées + perdues).

---

## XLA — Expérience (mesurée par les comportements)

### Renouvellement
- **Ce qu'il traduit** : le client est satisfait — il garde le consultant.
- **Calcul** : part des missions facturées arrivées à leur fin **prévue** dans les 12 mois qui ont été prolongées (`missionEvents` type `prolongation`).

### Sortie anticipée
- **Ce qu'il traduit** : une insatisfaction, côté client ou consultant (la cause n'est pas enregistrée).
- **Calcul** : part des missions facturées terminées dans les 12 mois dont la fin résulte d'une sortie anticipée (`missionEvents` type `sortie_anticipee`, dernière décision de fin).

### Clients récurrents
- **Ce qu'il traduit** : la confiance du client — il revient.
- **Calcul** : part des clients ayant fait une demande sur 12 mois qui avaient déjà une demande ou une mission avant.

### Intercontrat vécu
- **Ce qu'il traduit** : l'expérience du consultant — est-il laissé sans mission ?
- **Calcul** : jours d'intercontrat par consultant depuis le 1er janvier (même règle que le SLA Taux d'intercontrat), et leur part de son temps de présence.

---

## Accueil et suivis (2026-12-10)

Un référentiel, trois niveaux de zoom : l'Accueil montre toute l'activité, un suivi montre les mêmes indicateurs limités à une demande (même nom, même carte, même étiquette). Voir decisions/accueil-statistiques/.

### Phrase de l'Accueil
- **Consultants** : en mission = mission ou forfait en cours aujourd'hui, hors pause client ; intercontrat = présent dans l'effectif sans mission facturée (même règle que le SLA). Pour un commercial, les missions sont celles de ses clients et l'intercontrat devient « disponibles dans l'équipe ».
- **Prochaines fins** : les deux plus proches, avec le relais (assuré / placement en cours / sans relais à moins de 3 mois).
- **Tendance du CA** : dernier mois **terminé** comparé au mois d'avant ; écart de moins de **5 %** = stable. Le mois en cours n'est pas comparé (incomplet).
- Une partie sans objet disparaît de la phrase.

### À faire
Du plus urgent au moins urgent : demandes ouvertes sans CV après 4 h · candidats sans réponse depuis **5 jours** ou plus après leur 1er envoi · fins dans les 3 mois sans relais confirmé · opportunités ouvertes sans date de réception. Chaque ligne ouvre l'endroit où agir.

### Bandeaux des suivis
- **Opportunité** : Réactivité (SLA) · Délai de réponse client (KPI) · Entonnoir (KPI : candidats envoyés → en soutenance → retenus).
- **Prestation** : Réactivité de l'opportunité d'origine (SLA) · Délai de réponse client (KPI) · CA réalisé et attendu (KPI) · Fins à 3 mois avec relais (SLA intercontrat) · Renouvellement (XLA).

---

## À venir (décidé, non construit)

- **SLA remplacement** (idée notée le 2026-12-10, à définir) : délai entre un refus (soutenance refusée ou candidature perdue) et l'envoi du profil de remplacement. Ici le client attend ; seuil à fixer.

- **Motif de perte** (liste fermée) sur candidature perdue / opportunité abandonnée.
- **Pipeline pondéré** par les taux de conversion historiques.
- **Origine de l'opportunité**. (La date de décision client est enregistrée depuis le 2026-12-10 : voir Délai de réponse client.)
