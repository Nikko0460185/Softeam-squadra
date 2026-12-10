# Outcome — Accueil et indicateurs harmonisés

Rôle de ce fichier : ce qui a été livré. Voir [evidence.md](evidence.md) et [options.md](options.md).

## Livré (2026-12-10)

**Accueil** ([main.js](../../main.js) `buildAccueil()`, [index.html](../../index.html), [stats.css](../../styles/organisms/stats.css))
- « Statistiques » devient « Accueil », en premier dans la barre du haut, ouvert au démarrage (et par le logo).
- **Phrase de synthèse** : consultants en mission et en intercontrat (ou « disponibles » pour un commercial), deux prochaines fins avec leur relais, tendance du CA. Formulée pour une personne quand la page est limitée à un consultant (« vous êtes en mission chez… » pour le profil Consultant).
- **À faire** : demandes sans CV après 4 h · candidats sans réponse depuis 5 j ou plus · fins dans les 3 mois sans relais confirmé · opportunités ouvertes sans date de réception. Chaque ligne ouvre l'endroit où agir. Rien : « Tout est à jour ».
- **Indicateurs clés** : Réactivité (SLA), Intercontrat (SLA), CA du dernier mois terminé avec ses 6 derniers mois (KPI), Réponse du client (KPI). Valeurs reprises de `buildIndicateurs()` (`wrap.summary`), pas recalculées autrement.
- Statistiques complètes inchangées dessous, plus la carte KPI « Délai de réponse client · 12 mois ».

**Suivis**
- Opportunité : Réactivité · Délai de réponse client · Entonnoir (candidats envoyés → en soutenance → retenus).
- Prestation : Réactivité (opportunité d'origine) · Délai de réponse client · CA · Fins à 3 mois (SLA, avec relais) · Renouvellement (XLA).
- Cartes partagées : `oppReactiviteCard()`, `clientDelaisCard()`.

**Retirés à la demande de l'utilisatrice** (« ne servent plus ») : graphiques « Évolution du Chiffre d'Affaires » (CA confirmé, pipeline, masse salariale) et « Évolution du TJM & Taux d'occupation », bloc « Prochaines échéances — 90 jours » (repris par « À faire » et la phrase). Fonctions supprimées : `buildCaChart()`, `buildDualChart()`, `buildEventsDiv()`.

**Graphiques du suivi de prestation** (« pas à la hauteur des graphiques de l'Accueil ») : « CA attendu et réalisé » et « Staffing prévu et réel » utilisent maintenant le composant de l'Accueil, `buildMultiLineChart()`, rendu réutilisable par un paramètre `opts` (courbes masquées, mois choisi, format des valeurs). On y retrouve les couleurs, pointillés et repères de la palette `--chart-*`, la légende avec les valeurs du mois choisi (mois en cours par défaut), les courbes masquables et la valeur exacte au clic. L'état au mois en cours est écrit à côté du titre. Supprimés : `buildTwoLineChart()` et `buildLineChart()`, qui n'étaient plus utilisés.

## Vérification

- `node --check main.js` : syntaxe valide.
- Bac à sable sur la démo, profils Manager, Commercial et Consultant : phrase, À faire, indicateurs clés, deux bandeaux ; anciens tests (suivi, prestation, journal, délais, indicateurs) inchangés.
- **Non vérifié dans le navigateur** au moment de l'écrit.

## Reste à faire

- Le tableau des KPI du trimestre (`buildKpiStrip()`) reste entre les indicateurs clés et le référentiel : à revoir s'il fait doublon avec la carte CA.
