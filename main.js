// ─── CONSTANTS ───────────────────────────────────────────────────────────────
const COLORS = ['#818cf8','#34d399','#fb923c','#f472b6','#a78bfa','#22d3ee','#4ade80','#fbbf24','#60a5fa','#f87171'];
// Fenêtre large (1 an dans le passé, 2 ans dans le futur) pour qu'il y ait vraiment de quoi
// naviguer dans le temps (scroll horizontal natif + boutons Précédent/Aujourd'hui/Suivant,
// voir scrollGanttBy()/scrollGanttToToday()) — avant, seuls 15 mois fixes étaient affichés.
const GANTT_MONTHS = 36;
const GANTT_OFFSET = -12; // start 12 months before today

// ─── STATE ────────────────────────────────────────────────────────────────────
let S = { consultants: [], prestations: [], opportunites: [], candidatures: [], commerciaux: [] };
let filterCons   = null;  // null = all
let filterCommercial = null; // null = all — id d'un commercial, restreint par portefeuille client (commercialOwnsClient())
let filterStatus = 'all'; // bucket commun : 'all' | 'en_cours' | 'en_attente' | 'gagne' | 'perdu'
let filterType   = 'all'; // 'all' | 'prestation' | 'opportunite' — Vue liste uniquement
let currentView  = 'stats'; // l'Accueil (ex-Statistiques) s'ouvre au démarrage
let currentProfile = null; // { type: 'manager' } | { type: 'consultant', id } | { type: 'commercial', id }
let viewMode = 'consultants'; // 'consultants' | 'clients' — bascule de la Vue liste

// Temp modal state
let modalRevisions = []; // [{date, tjm}]
let modalCostRevisions = []; // [{date, coutComplet}]
let modalAbsences = []; // [{startDate, endDate, period?: 'matin'|'apres-midi'}] — pas de raison enregistrée
let modalCandidatures = []; // [{id, consultantId, status, bookPushes:[{id,date}], soutenances:[{id,date,resultat}]}]
let modalWonCandidatureId = null; // set par followMarkWon() (suivi d'opportunité), consommé par savePrestation()
let modalMissionEvents = []; // [{id, type: 'prolongation'|'pause'|'sortie_anticipee', date, resumeDate?}]
let prestModalSnapshot = null; // état du formulaire à l'ouverture, pour détecter une saisie non enregistrée (cancelPrestModal())
let oppModalSnapshot = null; // idem, pour la modale Opportunité (cancelOpportuniteModal())
// Prestation/Opportunité actuellement affichées dans "Suivre la demande" (null si le bloc
// correspondant n'existe pas pour cette demande) — voir openSuiviDemande().
let suiviDemandePrest = null;
let suiviDemandeOpp   = null;
let statsPeriod = 'quarterly'; // 'quarterly' | '5y' | '10y' — pilote les tableaux/graphiques du bas de la vue Statistiques

// Navigation dédiée au graphique "Chiffre d'affaires & Marge" (indépendante de statsPeriod)
let chartMode     = '1y';  // '1y' | '3y' | '5y'
let chartYear     = new Date().getFullYear(); // année affichée en mode '1y'
let chartFocusIdx = null;  // point sélectionné pour la légende (index dans les données affichées) ; null = auto (aujourd'hui)

// ─── PERSISTENCE ─────────────────────────────────────────────────────────────
async function load() {
  try {
    const res = await fetch('/api/data');
    if (res.ok) S = await res.json();
    S.opportunites = S.opportunites || [];
    S.candidatures = S.candidatures || [];
    S.commerciaux  = S.commerciaux  || [];
  } catch(e) {}
}
function save() {
  fetch('/api/data', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(S),
  }).catch(() => {});
}
function genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }

// ─── HELPERS ─────────────────────────────────────────────────────────────────
function consColor(id) {
  const i = S.consultants.findIndex(c => c.id === id);
  return COLORS[i % COLORS.length];
}

function initials(name) {
  return name.split(' ').map(n => n[0]).join('').slice(0,2).toUpperCase();
}

function fmtD(d) {
  if (!d) return '—';
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString('fr-FR', { day:'2-digit', month:'short', year:'2-digit' });
}

// Badges "Arrive le ..." / "Sortie le ..." pour les consultants pas encore
// arrivés ou déjà partis (ou dont le départ est planifié).
// Badge de tendance (↑/↓/≈) comparant une valeur au trimestre précédent.
function trendBadge(cur, prev) {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return '';
  const diff = cur - prev;
  const cls  = diff === 0 ? 'trend-flat' : diff > 0 ? 'trend-up' : 'trend-down';
  const pct  = prev !== 0 ? Math.round(Math.abs(diff) / Math.abs(prev) * 100) : null;
  const arrow = diff === 0 ? '≈' : (diff > 0 ? '↑' : '↓');
  return `<span class="trend-badge ${cls}" title="vs trimestre précédent">${arrow}${pct !== null ? ' '+pct+'%' : ''}</span>`;
}

function consultantStatusPills(c) {
  const today = new Date(); today.setHours(0,0,0,0);
  const pills = [];
  if (c.dateEntree) {
    const entree = new Date(c.dateEntree + 'T00:00:00');
    if (entree > today) pills.push(`<span class="status-pill pill-arrivee">Arrive le ${fmtD(c.dateEntree)}</span>`);
  }
  if (c.dateSortie) {
    const sortie = new Date(c.dateSortie + 'T23:59:59');
    const label = sortie < today ? 'Sorti(e) le' : 'Sortie le';
    pills.push(`<span class="status-pill pill-sortie">${label} ${fmtD(c.dateSortie)}</span>`);
  }
  return pills.length ? `<div class="status-pills">${pills.join('')}</div>` : '';
}

function statusLabel(s) {
  return { en_cours:'En cours', en_pause:'En pause', terminee:'Terminée' }[s] || s;
}

function opportuniteStatusLabel(s) {
  return { ouvert:'Ouvert', pourvu:'Gagnée', abandonne:'Perdue' }[s] || s;
}
function candidatureStatusLabel(s) {
  return { en_attente:'En attente', gagnee:'Gagnée', perdue:'Perdue' }[s] || s;
}
function resultatSoutenanceLabel(r) {
  return { en_attente:'En attente', validee:'Validée', refusee:'Refusée' }[r] || r;
}
function natureLabel(n) {
  return { mission:'Mission', forfait:'Forfait', projet_interne:'Projet interne' }[n] || 'Mission';
}

// Historique des modifications de mission (p.missionEvents : [{id, type, date, resumeDate?}],
// type = 'prolongation' | 'pause' | 'sortie_anticipee') — plusieurs entrées possibles dans le
// temps, comme tjmRevisions. lastEndEvent() = la décision la plus récente qui redéfinit la fin
// de mission (une prolongation ultérieure écrase une sortie anticipée plus ancienne, et
// inversement) ; une "pause" n'affecte pas la fin, seulement le statut pendant sa fenêtre.
function lastEndEvent(p) {
  const events = (p.missionEvents || []).filter(e => e.type === 'prolongation' || e.type === 'sortie_anticipee');
  return events.length ? events[events.length - 1] : null;
}
function activePause(p, atDate) {
  return (p.missionEvents || []).find(e => e.type === 'pause' && e.date <= atDate && (!e.resumeDate || e.resumeDate > atDate));
}
function effectiveEnd(p) {
  return lastEndEvent(p)?.date || p.endDate;
}

function todayStr() { return new Date().toISOString().slice(0,10); }

// Un commercial "possède" un client si son portefeuille (commercial.clients) contient ce nom,
// comparaison insensible à la casse/espaces — même nom que celui saisi dans `client` sur une
// opportunité/prestation (pas de référence par id, un commercial peut être ajouté après coup).
function commercialOwnsClient(commercial, client) {
  const needle = (client || '').trim().toLowerCase();
  return (commercial?.clients || []).some(c => c.trim().toLowerCase() === needle);
}
// Cherche, parmi S.commerciaux, celui dont le portefeuille contient ce client — utilisé pour
// pré-remplir le commercial attaché sur une opportunité/prestation (reste modifiable à la main).
function findCommercialForClient(client) {
  return S.commerciaux.find(co => commercialOwnsClient(co, client));
}
// Commercial actuellement connecté (profil "commercial" du panneau de lancement), ou null —
// à utiliser pour restreindre l'affichage à son portefeuille (commercialOwnsClient()).
function activeCommercial() {
  return filterCommercial ? S.commerciaux.find(co => co.id === filterCommercial) : null;
}

// Remplit un <select> "Commercial attaché" (modales Opportunité/Prestation) à partir de
// S.commerciaux, avec une option vide. Verrouillé sur lui-même pour un profil Commercial
// connecté — même principe que le verrouillage de f-cons pour un profil Consultant.
function populateCommercialSelect(selectId, selectedId) {
  const sel = document.getElementById(selectId);
  sel.innerHTML = '<option value="">— Aucun —</option>';
  S.commerciaux.forEach(co => {
    const o = document.createElement('option');
    o.value = co.id; o.textContent = co.name;
    sel.appendChild(o);
  });
  const isCommercialProfile = currentProfile?.type === 'commercial';
  sel.value = isCommercialProfile ? currentProfile.id : (selectedId || '');
  sel.disabled = isCommercialProfile;
}

// Pré-remplit le commercial attaché quand le client saisi correspond à un portefeuille connu —
// seulement si le champ est encore vide (ne jamais écraser un choix déjà fait à la main) et
// que le champ n'est pas verrouillé sur le profil Commercial connecté.
function autoSuggestCommercial(clientFieldId, commercialFieldId) {
  const sel = document.getElementById(commercialFieldId);
  if (sel.disabled || sel.value) return;
  const match = findCommercialForClient(document.getElementById(clientFieldId).value);
  if (match) sel.value = match.id;
}

// Toutes les prestations qui partagent la même entité (besoin/projet) — client + service
// client, pas le titre du profil (qui varie par consultant : lead/prod/dev, ou 1 UXR + 2
// product designers sur le même besoin). Voir decisions/vue-prestation-macro-micro/.
function prestationsForEntity(client, clientService) {
  return S.prestations
    .filter(p => p.client === client && (p.clientService||'') === (clientService||''))
    .sort((a,b) => a.startDate.localeCompare(b.startDate));
}

// nature/limite d'UO/commercial sont des réglages d'entité (voir f-nature/f-uo/f-commercial,
// devenus des champs cachés dans la modale Prestation) : à la création d'une nouvelle
// prestation, si le client+service saisi correspond à une entité déjà staffée par ailleurs, on
// hérite de ses réglages plutôt que de les laisser vides — pour un ajout à une entité qui
// n'existe pas encore, "Réglages de la prestation" (depuis "Suivre la demande") permet de les
// corriger juste après la création.
function inheritEntitySettingsFromClient() {
  const client = document.getElementById('f-client').value;
  const clientService = document.getElementById('f-service').value;
  const siblings = prestationsForEntity(client, clientService);
  if (siblings.length) {
    const ref = siblings[0];
    document.getElementById('f-nature').value      = ref.nature || 'mission';
    document.getElementById('f-uo').value           = ref.limiteUOAn || '';
    document.getElementById('f-commercial').value   = ref.commercialId || '';
  } else {
    // Pas d'entité existante pour hériter : on retombe sur la suggestion par portefeuille
    // client, comme avant (autoSuggestCommercial()), sans écraser un choix déjà fait.
    const match = findCommercialForClient(client);
    if (match && !document.getElementById('f-commercial').value) {
      document.getElementById('f-commercial').value = match.id;
    }
  }
  updateLockedSections();
}

// Statut calculé, jamais saisi à la main : une prestation existe toujours déjà confirmée
// (créée directement ou issue d'une candidature gagnée), donc seule la date (et une éventuelle
// pause en cours) compte pour savoir où elle en est — pas de risque d'un statut resté "En cours"
// après coup par oubli.
function prestationStatus(p) {
  const today = todayStr();
  if (activePause(p, today)) return 'en_pause';
  return effectiveEnd(p) < today ? 'terminee' : 'en_cours';
}

// Current TJM = last applicable revision or base TJM
function currentTjm(p) {
  const today = new Date().toISOString().slice(0,10);
  if (!p.tjmRevisions?.length) return p.tjm;
  // Une révision peut ne porter qu'un taux d'occupation (pas de TJM) : on ignore ces entrées ici,
  // on cherche la dernière qui renseigne bien un TJM.
  const past = p.tjmRevisions.filter(r => r.date <= today && r.tjm !== undefined);
  return past.length ? past[past.length-1].tjm : p.tjm;
}

// Coût complet applicable à une date donnée (YYYY-MM-DD) = dernière révision dont la date est
// atteinte à cette date, sinon le coût de base. Contrairement à currentTjm() (toujours "aujourd'hui"),
// atDate est paramétrable pour que chaque période statistique utilise le coût qui lui est propre.
function currentCoutComplet(c, atDate) {
  if (!c.coutCompletRevisions?.length) return c.coutComplet || 0;
  const past = c.coutCompletRevisions.filter(r => r.date <= atDate);
  return past.length ? past[past.length-1].coutComplet : (c.coutComplet || 0);
}

// Valeur de départ suggérée pour le TJM d'une nouvelle prestation (jamais en édition) : coût
// complet actuel du consultant sélectionné, majoré de la même marge cible que le "TC" déjà
// affiché dans la fiche consultant (updateTcDisplay()) — aucun nouveau champ, juste une
// suggestion modifiable à la main selon la négociation client. Ne touche jamais un champ déjà
// rempli (ex: TJM estimé repris d'une opportunité gagnée, qui garde la priorité).
function prefillTjmFromConsultant() {
  const tjmField = document.getElementById('f-tjm');
  if (tjmField.value) return;
  const consultant = S.consultants.find(c => c.id === document.getElementById('f-cons').value);
  if (!consultant) return;
  const cc = currentCoutComplet(consultant, todayStr());
  if (cc > 0) tjmField.value = Math.round(cc * 1.32);
}

// Jours ouvrés (lun-ven) réellement compris entre deux dates — un mois de 28 jours n'a pas le
// même coût qu'un mois de 31 jours.
function workingDays(start, end) {
  let count = 0;
  const d = new Date(start);
  while (d <= end) {
    const day = d.getDay();
    if (day !== 0 && day !== 6) count++;
    d.setDate(d.getDate() + 1);
  }
  return count;
}

// 1 = journée complète, 0.5 = demi-journée (matin/après-midi), 0 = pas d'absence ce jour-là.
function absenceFraction(consultant, dateStr) {
  if (!consultant?.absences?.length) return 0;
  return consultant.absences.reduce((frac, a) => {
    if (dateStr < a.startDate || dateStr > a.endDate) return frac;
    return Math.max(frac, a.period ? 0.5 : 1);
  }, 0);
}

// Fraction (0 à 1) de jours ouvrés non travaillés par le consultant staffé sur cette prestation,
// sur l'intersection de la fenêtre de calcul [pStart,pEnd] et de la fenêtre réelle de la
// prestation. Une pause de mission et une absence individuelle qui tombent sur le même jour ne
// se cumulent jamais (Math.max, pas +) — cf. decisions/jours-travailles-ca/evidence.md.
function unavailableFraction(p, consultant, pStart, pEnd) {
  const winStart = new Date(Math.max(pStart, new Date(p.startDate+'T00:00:00')));
  const winEnd   = new Date(Math.min(pEnd, new Date(effectiveEnd(p)+'T00:00:00')));
  if (winStart > winEnd) return 0;
  let weekdays = 0, unavailable = 0;
  const d = new Date(winStart);
  while (d <= winEnd) {
    const day = d.getDay();
    if (day !== 0 && day !== 6) {
      weekdays++;
      const dStr = d.toISOString().slice(0,10);
      unavailable += Math.max(activePause(p, dStr) ? 1 : 0, absenceFraction(consultant, dStr));
    }
    d.setDate(d.getDate() + 1);
  }
  return weekdays > 0 ? unavailable / weekdays : 0;
}

// ─── DEMO DATA ───────────────────────────────────────────────────────────────
function seedDemo() {
  const ids = [genId(), genId(), genId(), genId()];
  S.consultants = [
    { id: ids[0], name: 'Sophie Martin',   role: 'Lead Développeuse',  dateEntree: '2025-09-01', coutComplet: 450 },
    { id: ids[1], name: 'Thomas Bernard',  role: 'Chef de Projet',     dateEntree: '2025-06-01', coutComplet: 420 },
    { id: ids[2], name: 'Camille Petit',   role: 'Data Engineer',      dateEntree: '2025-03-01', coutComplet: 410 },
    { id: ids[3], name: 'Antoine Dubois',  role: 'Architecte Cloud',   dateEntree: '2024-09-01', coutComplet: 480 },
  ];
  S.commerciaux = [
    { id: genId(), name: 'Julie Tanguy',   clients: ['Orange', 'Airbus'] },
    { id: genId(), name: 'Marc Delattre',  clients: ['BNP Paribas', 'Société Générale', 'TotalEnergies'] },
  ];
  const n = new Date();
  const y = n.getFullYear(), m = n.getMonth();
  const d = (yr,mo,da) => new Date(yr,mo,da).toISOString().slice(0,10);

  // Statut non saisi (voir prestationStatus()) : les dates ci-dessous suffisent à le déduire —
  // pas de champ "status" sur ces objets.
  S.prestations = [
    {
      id: genId(), consultantId: ids[0],
      client: 'Société Générale', clientService: 'DSI — Pôle API',
      startDate: d(y,m-3,1), endDate: d(y,m+3,30),
      missionEvents: [{ id: genId(), type: 'prolongation', date: d(y,m+6,30) }],
      tjm: 700, fte: 5, nature: 'mission', tjmRevisions: [{ date: d(y,m-1,1), tjm: 720 }],
      notes: 'Extension confirmée pour Q4'
    },
    {
      id: genId(), consultantId: ids[1],
      client: 'Orange', clientService: 'PMO DSI',
      startDate: d(y,m-7,1), endDate: d(y,m-2,28),
      missionEvents: [],
      tjm: 620, fte: 5, nature: 'mission', tjmRevisions: [{ date: d(y,m-4,1), tjm: 650 }],
      notes: ''
    },
    {
      id: genId(), consultantId: ids[1],
      client: 'Carrefour', clientService: 'Digital & IT',
      startDate: d(y,m,1), endDate: d(y,m+7,31),
      missionEvents: [],
      tjm: 680, fte: 4, nature: 'mission', tjmRevisions: [],
      notes: 'Renouvellement trimestriel prévu — 4/5'
    },
    {
      id: genId(), consultantId: ids[2],
      client: 'TotalEnergies', clientService: 'Data & Analytics',
      startDate: d(y,m-2,15), endDate: d(y,m+5,14),
      missionEvents: [{ id: genId(), type: 'sortie_anticipee', date: d(y,m+2,28) }],
      fte: 5, nature: 'forfait', prixForfait: 60000, tjmRevisions: [],
      notes: 'Sortie anticipée négociée'
    },
    {
      id: genId(), consultantId: ids[3],
      client: 'SNCF', clientService: 'Systèmes Embarqués',
      startDate: d(y,m-6,1), endDate: d(y,m-3,31),
      missionEvents: [],
      tjm: 730, fte: 5, nature: 'mission', tjmRevisions: [],
      notes: ''
    },
  ];

  // Exemples d'opportunités — couvrent les issues possibles du pipeline : ouvertes (encore en
  // négociation, dont 2 issues d'anciennes prestations spéculatives — ce mécanisme hérité
  // n'existe plus, une demande en négociation est désormais une Opportunité dès le départ),
  // gagnée (liée à une vraie prestation ci-dessous), abandonnée.
  const oppWonId = genId();
  const axaPrestId = genId();
  S.prestations.push({
    id: axaPrestId, consultantId: ids[1],
    client: 'AXA', clientService: 'Assurance Digital',
    startDate: d(y,m-1,1), endDate: d(y,m+8,31),
    missionEvents: [],
    tjm: 710, fte: 5, nature: 'mission', tjmRevisions: [],
    notes: 'Mission démarrée suite à l\'opportunité gagnée'
  });

  const bnpOppId    = genId();
  const airbusOppId = genId();
  // receivedAt (réception de la demande, date + heure) et heure des envois : de quoi illustrer
  // l'indicateur de réactivité des Statistiques avec un cas par tranche (≤ 1 h 30, ≤ 4 h, > 4 h)
  // et une demande en retard sans envoi (Orange, reçue il y a 6 h).
  const sixHoursAgo = new Date(Date.now() - 6 * 3600000);
  const localDT = dt => new Date(dt - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  S.opportunites = [
    { id: genId(),      client: 'Renault',     clientService: 'Digital Factory',   titre: 'Product Owner',        createdAt: d(y,m,-10),  receivedAt: d(y,m,-10) + 'T09:15', status: 'ouvert', startDate: d(y,m+1,1), endDate: d(y,m+4,30), nature: '' },
    { id: bnpOppId,     client: 'BNP Paribas', clientService: 'CIB Digital',       titre: 'RFP en cours',         createdAt: d(y,m,-15),  receivedAt: d(y,m,-15) + 'T14:00', status: 'ouvert', startDate: d(y,m+7,1), endDate: d(y+1,m+2,28), nature: 'forfait', tjm: 750, fte: 5 },
    { id: airbusOppId,  client: 'Airbus',      clientService: 'IT Infrastructure', titre: 'Poste conditionné budget', createdAt: d(y,m,-5), receivedAt: d(y,m,-5) + 'T16:30', status: 'ouvert', startDate: d(y,m+2,1), endDate: d(y,m+11,30), nature: 'mission', tjm: 800, fte: 5 },
    { id: oppWonId,     client: 'AXA',         clientService: 'Assurance Digital', titre: 'Architecte Data',      createdAt: d(y,m-2,5),  receivedAt: d(y,m-2,5) + 'T08:45', status: 'pourvu' },
    { id: genId(),      client: 'Décathlon',   clientService: 'E-commerce',        titre: 'Lead Data Engineer',   createdAt: d(y,m-1,15), receivedAt: d(y,m-1,15) + 'T11:00', status: 'abandonne' },
    { id: genId(),      client: 'Orange',      clientService: 'Cloud & Infra',     titre: 'Scrum Master',         createdAt: todayStr(),  receivedAt: localDT(sixHoursAgo), status: 'ouvert', nature: 'mission' },
  ];
  S.candidatures = [
    {
      id: genId(), opportuniteId: S.opportunites[0].id, consultantId: ids[2], status: 'en_attente',
      bookPushes: [{ id: genId(), date: d(y,m,-10), time: '10:20' }],   // 1 h 05 : idéal
      soutenances: [{ id: genId(), date: d(y,m,-3), resultat: 'en_attente', requestedAt: d(y,m,-7) }],   // réponse en 3 j
    },
    {
      id: genId(), opportuniteId: bnpOppId, consultantId: ids[0], status: 'en_attente',
      bookPushes: [{ id: genId(), date: d(y,m,-15), time: '17:10' }],   // 3 h 10 : dans l'objectif
      soutenances: [{ id: genId(), date: d(y,m,-6), resultat: 'en_attente', requestedAt: d(y,m,-10) }],
    },
    {
      id: genId(), opportuniteId: airbusOppId, consultantId: ids[3], status: 'en_attente',
      bookPushes: [{ id: genId(), date: d(y,m,-4), time: '09:00' }],    // 16 h 30 : hors objectif
      soutenances: [],
    },
    {
      id: genId(), opportuniteId: oppWonId, consultantId: ids[1], status: 'gagnee', prestationId: axaPrestId,
      bookPushes: [{ id: genId(), date: d(y,m-2,5), time: '10:00' }],   // 1 h 15 : idéal
      soutenances: [{ id: genId(), date: d(y,m-2,20), resultat: 'validee', requestedAt: d(y,m-2,12), decidedAt: d(y,m-2,24) }],
    },
    {
      id: genId(), opportuniteId: S.opportunites[4].id, consultantId: ids[2], status: 'perdue',
      bookPushes: [{ id: genId(), date: d(y,m-1,17), time: '09:30' }, { id: genId(), date: d(y,m-1,25), time: '14:00' }],
      soutenances: [{ id: genId(), date: d(y,m,-20), resultat: 'refusee' }],
    },
  ];

  save();
}

// ─── TAILLE DU TEXTE (espace utilisateur) ────────────────────────────────────
// Change la taille de la racine <html> : tout le texte de l'app suit proportionnellement,
// puisque tout est en rem (voir styles/tokens.css, --text-*) depuis l'audit accessibilité du
// 2026-08-29. Persisté par navigateur (localStorage), pas par profil applicatif.
const TEXT_SCALE_STEPS = [100, 112, 125, 140, 160]; // %
let textScaleIndex = 0;

function initTextScale() {
  const stored = parseInt(localStorage.getItem('squadra_text_scale_index'));
  textScaleIndex = (!isNaN(stored) && stored >= 0 && stored < TEXT_SCALE_STEPS.length) ? stored : 0;
  applyTextScale();
}
function applyTextScale() {
  const pct = TEXT_SCALE_STEPS[textScaleIndex];
  document.documentElement.style.fontSize = pct + '%';
  document.getElementById('text-scale-indicator').textContent = pct + '%';
  document.getElementById('btn-text-scale-down').disabled = textScaleIndex === 0;
  document.getElementById('btn-text-scale-up').disabled   = textScaleIndex === TEXT_SCALE_STEPS.length - 1;
  localStorage.setItem('squadra_text_scale_index', textScaleIndex);
}
function increaseTextScale() {
  if (textScaleIndex < TEXT_SCALE_STEPS.length - 1) { textScaleIndex++; applyTextScale(); }
}
function decreaseTextScale() {
  if (textScaleIndex > 0) { textScaleIndex--; applyTextScale(); }
}
initTextScale();

// ─── THÈME CLAIR / SOMBRE (espace utilisateur, menu « Mon compte ») ─────────────
// Mécanisme canonique Softeam (ds-softeam-fondation §3.1) : sans attribut sur <html>, l'app suit
// le réglage du système ; data-theme="light"/"dark" force un choix, qui l'emporte (styles/tokens.css
// déclare les 2 cas). Persisté par navigateur (localStorage), comme la taille du texte ; appliqué
// dès le <head> d'index.html pour éviter un flash au chargement.
const mqDark = window.matchMedia('(prefers-color-scheme: dark)');
function currentTheme() {
  return document.documentElement.dataset.theme || (mqDark.matches ? 'dark' : 'light');
}
function applyThemeLabel() {
  document.getElementById('btn-theme-toggle').textContent =
    currentTheme() === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre';
}
function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('squadra_theme', next);
  applyThemeLabel();
}
// Si aucun choix n'est forcé et que le système change de thème, le libellé suit.
mqDark.addEventListener('change', applyThemeLabel);
applyThemeLabel();

// ─── INIT ─────────────────────────────────────────────────────────────────────
load().then(() => {
  if (!S.consultants?.length) seedDemo();
  populateProfileSelect();
  openModalA11y('profile-overlay'); // ouverte par défaut au premier chargement (voir index.html)
});

// ─── PROFILE (panneau de lancement) ─────────────────────────────────────────
// 3 groupes : Manager (vue globale), Commercial (restreint à son portefeuille client,
// voir commercialOwnsClient()) et Consultant (restreint à sa propre ligne). Les valeurs
// commercial sont préfixées "commercial:" pour les distinguer des ids consultant dans le
// même <select> à plat.
function populateProfileSelect(preselect) {
  const sel = document.getElementById('profile-select');
  sel.innerHTML = '';
  const manager = document.createElement('option');
  manager.value = 'manager';
  manager.textContent = 'Manager — vue globale';
  sel.appendChild(manager);

  if (S.commerciaux.length) {
    const grp = document.createElement('optgroup');
    grp.label = 'Commercial';
    S.commerciaux.forEach(co => {
      const o = document.createElement('option');
      o.value = 'commercial:' + co.id;
      o.textContent = co.name;
      grp.appendChild(o);
    });
    sel.appendChild(grp);
  }

  const grpCons = document.createElement('optgroup');
  grpCons.label = 'Consultant';
  S.consultants.forEach(c => {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    grpCons.appendChild(o);
  });
  sel.appendChild(grpCons);

  if (preselect) sel.value = preselect;
}

function confirmProfile() {
  const val = document.getElementById('profile-select').value;
  if (val === 'manager') {
    currentProfile = { type: 'manager' };
    filterCons = null;
    filterCommercial = null;
  } else if (val.startsWith('commercial:')) {
    const id = val.slice('commercial:'.length);
    currentProfile = { type: 'commercial', id };
    filterCons = null;
    filterCommercial = id;
    // La restriction par portefeuille client (commercialOwnsClient()) n'a de sens qu'en vue
    // clients — la vue consultants n'est pas organisée par client et laisserait tout voir.
    viewMode = 'clients';
  } else {
    currentProfile = { type: 'consultant', id: val };
    filterCons = val;
    filterCommercial = null;
  }
  closeModal('profile-overlay');
  // Titre du menu « Mon compte » = qui est connecté ; le bouton l'annonce aussi aux lecteurs
  // d'écran (« Mon compte, {nom} », charte §15) — l'étiquette contient bien le texte visible.
  let who;
  if (currentProfile.type === 'manager') who = 'Manager';
  else if (currentProfile.type === 'commercial') who = S.commerciaux.find(c => c.id === currentProfile.id)?.name || '';
  else who = S.consultants.find(c => c.id === val)?.name || '';
  document.getElementById('profile-badge-label').textContent = who;
  document.querySelector('#user-menu .user-menu-summary').setAttribute('aria-label', `Mon compte, ${who}`);
  switchView(currentView); // affiche la vue courante (l'Accueil au premier choix de profil)
}

// ─── SIDEBAR EN TIROIR (fenêtre étroite <900px) ─────────────────────────────
// Sous 900px, la colonne Consultants devient un tiroir superposé (voir styles/organisms/sidebar.css)
// et regroupe aussi la navigation principale et les 2 boutons "Ajouter..." de la barre du haut
// (déplacés ici, pas dupliqués : mêmes éléments DOM relocalisés, pour garder onclick/id intacts et
// éviter toute désynchronisation — et rien n'est masqué, charte ds-softeam-structure §1.2).
const mqNarrow = window.matchMedia('(max-width: 900px)');

function relocateTopbarActions(e) {
  const narrow = e ? e.matches : mqNarrow.matches;
  const slot = document.getElementById('sidebar-actions');
  const anchor = document.getElementById('topbar-actions');
  const nav = document.getElementById('main-nav');
  const btnOpp = document.getElementById('btn-add-opportunite');
  const btnPrest = document.getElementById('btn-add-prestation');
  if (narrow) {
    document.getElementById('sidebar-nav-slot').appendChild(nav);
    slot.appendChild(btnOpp); slot.appendChild(btnPrest);
  } else {
    anchor.before(nav);
    anchor.appendChild(btnOpp); anchor.appendChild(btnPrest);
  }
}
mqNarrow.addEventListener('change', relocateTopbarActions);
relocateTopbarActions();

function openSidebarDrawer() {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('sidebar-backdrop').classList.add('open');
  document.getElementById('btn-sidebar-toggle').setAttribute('aria-expanded', 'true');
}
function closeSidebarDrawer() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-backdrop').classList.remove('open');
  document.getElementById('btn-sidebar-toggle').setAttribute('aria-expanded', 'false');
}
function toggleSidebarDrawer() {
  document.getElementById('sidebar').classList.contains('open') ? closeSidebarDrawer() : openSidebarDrawer();
}
// Ferme le tiroir dès qu'une action est choisie dedans (navigation, filtre consultant,
// "Ajouter...") — évite qu'il reste ouvert par-dessus le contenu après un choix.
document.getElementById('sidebar').addEventListener('click', (e) => {
  if (mqNarrow.matches && e.target.closest('button, .nav-item')) closeSidebarDrawer();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.getElementById('sidebar').classList.contains('open')) closeSidebarDrawer();
});

function openProfileSwitcher() {
  document.getElementById('user-menu').removeAttribute('open');
  const preselect = currentProfile?.type === 'manager' ? 'manager'
    : currentProfile?.type === 'commercial' ? 'commercial:' + currentProfile.id
    : currentProfile?.id;
  populateProfileSelect(preselect);
  document.getElementById('profile-overlay').classList.add('open');
  openModalA11y('profile-overlay');
}

// Ferme le menu utilisateur (barre du haut) au clic en dehors — <details> ne le fait pas nativement.
document.addEventListener('click', (e) => {
  const menu = document.getElementById('user-menu');
  if (menu?.open && !menu.contains(e.target)) menu.removeAttribute('open');
});

// ─── RENDER DISPATCHER ───────────────────────────────────────────────────────
function render() {
  renderSidebar();
  if      (currentView === 'gantt') renderGantt();
  else if (currentView === 'list')  renderList();
  else                               renderStats();
}

// ─── SIDEBAR ─────────────────────────────────────────────────────────────────
function renderSidebar() {
  const isConsultant = currentProfile?.type === 'consultant';
  const isManager     = currentProfile?.type === 'manager';
  document.getElementById('cons-count').textContent = S.consultants.length;
  const el = document.getElementById('cons-list');
  el.innerHTML = '';

  // "Ajouter un consultant" : seul le Manager gère le référentiel de consultants (un
  // Commercial n'en a pas besoin, un Consultant encore moins). Idem pour l'entrée "Gérer les
  // commerciaux" du menu "Connecté" (voir openCommerciauxManageModal()).
  document.getElementById('btn-add-consultant').style.display = isManager ? 'flex' : 'none';
  document.getElementById('user-menu-admin').style.display = isManager ? '' : 'none'; // bouton + son séparateur

  if (!isConsultant) {
    // All
    const all = document.createElement('div');
    all.className = 'consultant-item' + (filterCons === null ? ' active' : '');
    all.innerHTML = `
      <div class="avatar" style="background:var(--surface2);color:var(--text-dim)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
      </div>
      <div class="consultant-name">Toute l'équipe</div>`;
    all.onclick = () => { filterCons = null; render(); };
    el.appendChild(all);
  }

  const cons = isConsultant ? S.consultants.filter(c => c.id === currentProfile.id) : S.consultants;
  cons.forEach(c => {
    const color = consColor(c.id);
    const item  = document.createElement('div');
    item.className = 'consultant-item' + (filterCons === c.id ? ' active' : '');
    item.innerHTML = `
      <div class="avatar" style="background:${color}22;color:${color}">${initials(c.name)}</div>
      <div class="consultant-name">${c.name}<small>${c.role || ''}</small>${consultantStatusPills(c)}</div>
      <button class="btn-icon" onclick="event.stopPropagation();openConsModal('${c.id}')" title="Modifier" aria-label="Modifier ${c.name}">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      </button>`;
    item.onclick = () => { filterCons = c.id; render(); };
    el.appendChild(item);
  });
}

// ─── COMMERCIAUX — POPUP DE GESTION (menu "Connecté", Manager uniquement) ──────────────────
// Aide à la présentation de l'outil (configurer rapidement qui sont les commerciaux et leur
// portefeuille), pas une fonction finale de l'interface — voir le commentaire dans index.html.
function openCommerciauxManageModal() {
  document.getElementById('user-menu').removeAttribute('open');
  renderCommerciauxManageList();
  document.getElementById('commerciaux-manage-overlay').classList.add('open');
  openModalA11y('commerciaux-manage-overlay');
}

function renderCommerciauxManageList() {
  const el = document.getElementById('commerciaux-manage-list');
  el.innerHTML = '';
  if (!S.commerciaux.length) {
    el.innerHTML = `<div style="padding:10px 0;color:var(--text-muted);font-size:var(--text-base)">Aucun commercial pour l'instant.</div>`;
    return;
  }
  S.commerciaux.forEach(co => {
    const item = document.createElement('div');
    item.className = 'consultant-item';
    item.innerHTML = `
      <div class="avatar" style="background:var(--surface2);color:var(--text-dim)">${initials(co.name)}</div>
      <div class="consultant-name">${co.name}<small>${(co.clients||[]).join(', ')}</small></div>
      <button class="btn-icon" onclick="editCommercialFromManageList('${co.id}')" title="Modifier" aria-label="Modifier ${co.name}">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      </button>`;
    el.appendChild(item);
  });
}

// La modale d'édition (COMMERCIAL MODAL) s'ouvre par-dessus celle-ci, qui se referme pour
// éviter 2 modales "open" en même temps (ambiguïté sinon sur la touche Échap, voir le
// gestionnaire global de keydown) — elle se réouvre au retour (cancelCommercialModal(),
// saveCommercial(), deleteCommercial()).
function editCommercialFromManageList(id) {
  closeModal('commerciaux-manage-overlay');
  openCommercialModal(id);
}

// ─── COMMERCIAL MODAL (ajout/édition d'un seul commercial) ─────────────────────
function openCommercialModal(id) {
  clearFieldErrors(['co-name']);
  document.getElementById('commercial-overlay').classList.add('open');
  if (id) {
    const co = S.commerciaux.find(x => x.id === id);
    document.getElementById('commercial-modal-title').textContent = 'Modifier le commercial';
    document.getElementById('btn-del-commercial').style.display = 'block';
    document.getElementById('co-id').value      = co.id;
    document.getElementById('co-name').value    = co.name;
    document.getElementById('co-clients').value = (co.clients || []).join(', ');
  } else {
    document.getElementById('commercial-modal-title').textContent = 'Nouveau commercial';
    document.getElementById('btn-del-commercial').style.display = 'none';
    document.getElementById('co-id').value = document.getElementById('co-name').value =
      document.getElementById('co-clients').value = '';
  }
  openModalA11y('commercial-overlay');
}

// Toujours revenir au popup de gestion en quittant cette modale (×, Annuler, Échap, clic en
// dehors — voir MODAL_CANCEL) : elle n'est jamais ouverte autrement que depuis ce popup.
function cancelCommercialModal() {
  closeModal('commercial-overlay');
  openCommerciauxManageModal();
}

function saveCommercial() {
  const id      = document.getElementById('co-id').value;
  const name    = document.getElementById('co-name').value.trim();
  const clients = document.getElementById('co-clients').value.split(',').map(s => s.trim()).filter(Boolean);
  clearFieldErrors(['co-name']);
  if (!name) {
    markFieldInvalid('co-name', 'Ce champ est obligatoire.');
    showToast('Merci de compléter les champs obligatoires en surbrillance', 'error');
    document.getElementById('co-name').focus();
    return;
  }
  if (id) {
    const i = S.commerciaux.findIndex(c => c.id === id);
    if (i >= 0) S.commerciaux[i] = { ...S.commerciaux[i], name, clients: clients.length ? clients : undefined };
  } else {
    S.commerciaux.push({ id: genId(), name, ...(clients.length ? { clients } : {}) });
  }
  save(); closeModal('commercial-overlay'); render();
  openCommerciauxManageModal();
  showToast('Commercial enregistré', 'success');
}

function deleteCommercial() {
  const id = document.getElementById('co-id').value;
  if (!id) return;
  const nb = S.opportunites.filter(o => o.commercialId === id).length
    + S.prestations.filter(p => p.commercialId === id).length;
  const msg = nb > 0
    ? `Ce commercial est attaché à ${nb} opportunité(s)/prestation(s). Supprimer quand même ?`
    : 'Supprimer ce commercial ?';
  if (!confirm(msg)) return;
  S.commerciaux = S.commerciaux.filter(c => c.id !== id);
  if (filterCommercial === id) filterCommercial = null;
  save(); closeModal('commercial-overlay'); render();
  openCommerciauxManageModal();
  showToast('Commercial supprimé');
}

// ─── GANTT ────────────────────────────────────────────────────────────────────
let ganttScrollInitialized = false; // centre sur aujourd'hui une seule fois, au tout 1er rendu
function renderGantt() {
  const scroller = document.getElementById('gantt-scroll');
  const prevScrollTop  = scroller.scrollTop;
  const prevScrollLeft = scroller.scrollLeft;
  const today = new Date();
  const rangeStart = new Date(today.getFullYear(), today.getMonth() + GANTT_OFFSET, 1);
  const months = [];
  for (let i = 0; i < GANTT_MONTHS; i++) {
    months.push(new Date(rangeStart.getFullYear(), rangeStart.getMonth() + i, 1));
  }
  const rangeEnd = new Date(rangeStart.getFullYear(), rangeStart.getMonth() + GANTT_MONTHS, 0);
  const totalDays = (rangeEnd - rangeStart) / 86400000 + 1;

  function px(dateStr) {
    const days = (new Date(dateStr + 'T00:00:00') - rangeStart) / 86400000;
    return Math.max(0, Math.min(100, days / totalDays * 100));
  }
  function clamp(v) { return Math.max(0, Math.min(100, v)); }

  // Header
  const mEl = document.getElementById('gantt-months');
  mEl.innerHTML = '';
  months.forEach(m => {
    const isCurrent = m.getFullYear() === today.getFullYear() && m.getMonth() === today.getMonth();
    const div = document.createElement('div');
    div.className = 'gantt-month' + (isCurrent ? ' current-month' : '');
    div.innerHTML = `<span class="gantt-month-label">${m.toLocaleDateString('fr-FR',{month:'short'})}</span><span class="gantt-month-year">${m.getFullYear()}</span>`;
    mEl.appendChild(div);
  });

  const todayPct = px(today.toISOString().slice(0,10));
  document.getElementById('gantt-label-col').textContent = viewMode === 'clients' ? 'Client' : 'Consultant';
  // #gantt-wrapper n'avait que min-width:100% : sans largeur explicite, un bloc en display:flex
  // ne s'agrandit jamais pour ses enfants qui débordent (ici les 36 colonnes-mois à min-width
  // 80px). Conséquence concrète : la colonne des noms (position:sticky) ne pouvait rester figée
  // que sur ~1 écran de large, puis "décrochait" et défilait comme le reste — et les barres,
  // positionnées en % de .gantt-timeline, se calculaient sur cette même largeur trop étroite au
  // lieu des 36 mois réels, donc la ligne entière (nom + barres) disparaissait au-delà. Fixer la
  // largeur du wrapper au total réel (colonne des noms + 36 mois) règle les deux à la source —
  // mais seulement quand ce total dépasse l'écran : sinon la largeur en pixels écraserait
  // min-width:100% et empêcherait l'en-tête de remplir tout le conteneur sur un grand écran.
  const wrapperEl = document.getElementById('gantt-wrapper');
  const labelColWidth = document.getElementById('gantt-label-col').offsetWidth;
  const colW = ganttColWidth();
  const contentWidth = labelColWidth + colW * GANTT_MONTHS;
  const availableWidth = document.getElementById('gantt-scroll').clientWidth;
  wrapperEl.style.width = contentWidth > availableWidth ? contentWidth + 'px' : '';
  const rowsData = ganttRowsData();
  const rows = document.getElementById('gantt-rows');
  rows.innerHTML = '';

  if (!rowsData.length) {
    rows.innerHTML = viewMode === 'clients'
      ? `<div class="empty-state"><h3>Aucun client</h3><p>Ajoutez une opportunité ou une prestation.</p></div>`
      : `<div class="empty-state"><h3>Aucun consultant</h3><p>Ajoutez des consultants depuis le panneau gauche.</p></div>`;
    return;
  }

  rowsData.forEach((row, idx) => {
    const stacked = stackBars(row.items);
    const rowH = Math.max(54, stacked.length * 40 + 14);

    const rowEl = document.createElement('div');
    rowEl.className = 'gantt-row';
    rowEl.style.minHeight = rowH + 'px';
    rowEl.innerHTML = `
      <div class="gantt-row-label" style="min-height:${rowH}px">${row.label}</div>
      <div class="gantt-timeline" id="tl-${idx}" style="min-height:${rowH}px"></div>`;
    rows.appendChild(rowEl);

    const tl = document.getElementById(`tl-${idx}`);

    // Grid lines + today
    months.forEach((_, i) => {
      const l = document.createElement('div');
      l.className = 'gantt-grid-line';
      l.style.left = (i / GANTT_MONTHS * 100) + '%';
      tl.appendChild(l);
    });
    // Ligne de fermeture à droite : la boucle ci-dessus ne pose une ligne qu'au début de
    // chaque mois, donc sans elle le dernier mois affiché n'a pas de bordure sur son bord droit.
    const closingLine = document.createElement('div');
    closingLine.className = 'gantt-grid-line';
    closingLine.style.right = '0';
    tl.appendChild(closingLine);
    if (todayPct > 0 && todayPct < 100) {
      const t = document.createElement('div');
      t.className = 'gantt-today-line';
      t.style.left = todayPct + '%';
      t.title = "Aujourd'hui";
      tl.appendChild(t);
    }

    // Bars — each segment positioned absolutely (left/width as % of timeline)
    stacked.forEach((stackRow, rowIdx) => {
      stackRow.forEach(p => {
        const startPct = px(p.startDate);
        const endPct   = px(p.endDate);
        const top      = 12 + rowIdx * 40;
        const label    = p.client + (p.clientService ? ` · ${p.clientService}` : '');
        const pId      = p.id;
        const tt = p.kind === 'pipeline'
          ? buildPipelineTooltip(p)
          : buildTooltip(p, S.consultants.find(x => x.id === p.consultantId));
        const onClick = p.kind === 'pipeline'
          ? () => openSuiviDemande(null, S.opportunites.find(o => o.id === p.oppId))
          : () => openSuiviDemande(S.prestations.find(x => x.id === pId), null);
        // Statut calculé pour une vraie prestation ; les items pipeline gardent leur statut
        // littéral 'pipeline' (fixé par pipelineItemFrom*()), pas de date à comparer pour eux.
        const barStatus = p.kind === 'pipeline' ? p.status : prestationStatus(p);

        const endEvt = p.kind === 'pipeline' ? null : lastEndEvent(p);

        const maxRight = Math.max(endPct,
          endEvt?.type === 'prolongation' ? px(endEvt.date) : endPct);
        if (maxRight <= 0 || startPct >= 100) return;

        function seg(cls, left, width, extraStyle, html) {
          if (width <= 0) return;
          const el = document.createElement('div');
          el.className = cls;
          el.style.cssText = `position:absolute;left:${left}%;width:${Math.max(0.4,width)}%;top:${top}px;${extraStyle||''}`;
          el.innerHTML = html || '';
          el.title = tt;
          el.onclick = onClick;
          tl.appendChild(el);
        }

        if (endEvt?.type === 'prolongation' && endEvt.date > p.endDate) {
          const mainL = clamp(startPct);
          const mainW = clamp(endPct) - mainL;
          const extL  = clamp(endPct);
          const extW  = clamp(px(endEvt.date)) - extL;
          seg(`prest-bar bar-${barStatus}`, mainL, mainW,
            extW > 0 ? 'border-radius:4px 0 0 4px;' : '',
            `<div class="bar-dot"></div>${label}`);
          if (extW > 0)
            seg(`ext-bar ext-bar-${barStatus}`, extL, extW, '', `↗ ${fmtD(endEvt.date)}`);

        } else if (endEvt?.type === 'sortie_anticipee' && endEvt.date < p.endDate) {
          const exitPct = px(endEvt.date);
          const mainL   = clamp(startPct);
          const mainW   = clamp(exitPct) - mainL;
          const tailL   = clamp(exitPct);
          const tailW   = clamp(endPct) - tailL;
          seg(`prest-bar bar-${barStatus}`, mainL, mainW,
            tailW > 0 ? 'border-radius:4px 0 0 4px;' : '',
            `<div class="bar-dot"></div>${label}`);
          if (tailW > 0)
            seg('exit-bar', tailL, tailW, '', '');

        } else {
          const effPct = px(effectiveEnd(p));
          seg(`prest-bar bar-${barStatus}`, clamp(startPct), clamp(effPct) - clamp(startPct), '',
            `<div class="bar-dot"></div>${label}`);
        }
      });
    });
  });

  scroller.scrollTop = prevScrollTop;
  if (ganttScrollInitialized) {
    scroller.scrollLeft = prevScrollLeft;
  } else {
    scrollGanttToToday();
    ganttScrollInitialized = true;
  }
}

// Largeur réelle d'une colonne-mois, mesurée dans le DOM (fixe à ~80px dès que la fenêtre de
// 36 mois déborde du conteneur — voir .gantt-month{min-width:80px} — mais mesurer reste plus
// sûr que supposer cette valeur).
function ganttColWidth() {
  const monthEl = document.querySelector('.gantt-month');
  return monthEl ? monthEl.offsetWidth : 80;
}
function scrollGanttBy(monthsDelta) {
  document.getElementById('gantt-scroll').scrollBy({ left: monthsDelta * ganttColWidth(), behavior: 'smooth' });
}
function scrollGanttToToday() {
  const scroller = document.getElementById('gantt-scroll');
  const label = document.querySelector('.gantt-row-label');
  const todayLine = document.querySelector('.gantt-today-line');
  let target;
  if (label && todayLine) {
    // Positionné juste à droite de la colonne des noms (pas centré) : dès l'ouverture,
    // l'utilisateur voit tout de suite où on en est aujourd'hui, sans avoir à chercher la
    // ligne bleue dans l'écran. Mesure réelle (getBoundingClientRect) plutôt que calculée à
    // partir de la largeur de colonne-mois : évite de dépendre de la largeur de la barre
    // latérale ou du padding de la colonne des noms, qui faussaient un calcul en pourcentage.
    scroller.scrollLeft = 0;
    const labelRight = label.getBoundingClientRect().right;
    const todayLeft  = todayLine.getBoundingClientRect().left;
    target = Math.max(0, todayLeft - labelRight - 16);
  } else {
    // Aucune ligne "aujourd'hui" dans la fenêtre affichée (todayPct hors 0-100) : repli sur
    // la colonne-mois correspondante.
    const todayColIndex = -GANTT_OFFSET; // aujourd'hui tombe dans cette colonne-mois, par construction du rangeStart
    target = Math.max(0, todayColIndex * ganttColWidth());
  }
  scroller.scrollTo({ left: target, behavior: ganttScrollInitialized ? 'smooth' : 'auto' });
}

function buildTooltip(p, c) {
  let lines = [`${c.name}`, `${p.client}${p.clientService ? ' / '+p.clientService : ''}`,
    `${fmtD(p.startDate)} → ${fmtD(p.endDate)}`];
  const endEvt = lastEndEvent(p);
  if (endEvt?.type === 'prolongation')     lines.push(`Prolongé jusqu'au ${fmtD(endEvt.date)}`);
  if (endEvt?.type === 'sortie_anticipee') lines.push(`Sortie anticipée: ${fmtD(endEvt.date)}`);
  const pause = activePause(p, todayStr());
  if (pause) lines.push(`En pause depuis le ${fmtD(pause.date)}${pause.resumeDate ? ` (reprise le ${fmtD(pause.resumeDate)})` : ''}`);
  lines.push(`TJM: ${currentTjm(p).toLocaleString('fr-FR')} €/j`);
  return lines.join('\n');
}

function stackBars(prests) {
  const sorted = [...prests].sort((a,b) => a.startDate.localeCompare(b.startDate));
  const result = [];
  sorted.forEach(p => {
    let placed = false;
    for (let i = 0; i < result.length; i++) {
      const last = result[i][result[i].length - 1];
      if (p.startDate >= effectiveEnd(last)) { result[i].push(p); placed = true; break; }
    }
    if (!placed) result.push([p]);
  });
  return result;
}

function buildPipelineTooltip(item) {
  return [`Pipeline — ${item.client}${item.clientService ? ' / '+item.clientService : ''}`,
    item.label || '', `${fmtD(item.startDate)} → ${fmtD(item.endDate)}`].filter(Boolean).join('\n');
}

// Barre spéculative Gantt : uniquement tant que l'opportunité/candidature est encore en attente
// (gagnée → la vraie prestation couvre déjà la période ; perdue/abandonnée → ça n'a pas eu
// lieu) et seulement si les 2 dates prévisionnelles sont renseignées (sinon rien à tracer).
function pipelineItemFromOpportunite(opp) {
  if (opp.status !== 'ouvert' || !opp.startDate || !opp.endDate) return null;
  return { kind: 'pipeline', id: opp.id, oppId: opp.id, startDate: opp.startDate, endDate: opp.endDate,
    status: 'pipeline', client: opp.client, clientService: opp.clientService, label: opp.titre };
}
function pipelineItemFromCandidature(cand) {
  const opp = S.opportunites.find(o => o.id === cand.opportuniteId);
  if (!opp || cand.status !== 'en_attente' || !opp.startDate || !opp.endDate) return null;
  return { kind: 'pipeline', id: cand.id, oppId: opp.id, startDate: opp.startDate, endDate: opp.endDate,
    status: 'pipeline', client: opp.client, clientService: opp.clientService, label: opp.titre };
}

// Lignes du Gantt selon viewMode — même bascule globale que la Vue liste (setViewMode()).
// Mode clients : regroupement identique à renderListClients() (main.js), mais les items
// pipeline sont restreints aux opportunités encore "ouvert" (pas tout le cycle de vie).
function ganttRowsData() {
  if (viewMode === 'clients') {
    const commercial = activeCommercial();
    const opps = filterCons
      ? S.opportunites.filter(o => S.candidatures.some(c => c.opportuniteId===o.id && c.consultantId===filterCons))
      : S.opportunites;
    const clients = [...new Set([
      ...opps.map(o => o.client),
      ...S.prestations.filter(p => !filterCons || p.consultantId === filterCons).map(p => p.client),
    ])]
      .filter(client => !commercial || commercialOwnsClient(commercial, client))
      .sort((a,b) => a.localeCompare(b));

    return clients.map(client => {
      const prests = S.prestations
        .filter(p => p.client === client && (!filterCons || p.consultantId === filterCons) && matchStatusAndType('prestation', prestationStatus(p)))
        .map(p => ({...p, kind: 'prestation'}));
      const pipeline = opps
        .filter(o => o.client === client && matchStatusAndType('opportunite', o.status))
        .map(pipelineItemFromOpportunite).filter(Boolean);
      return { id: client, label: client, items: [...prests, ...pipeline] };
    });
  }

  const cons = filterCons ? S.consultants.filter(c => c.id === filterCons) : S.consultants;
  return cons.map(c => {
    const prests = S.prestations
      .filter(p => p.consultantId === c.id && matchStatusAndType('prestation', prestationStatus(p)))
      .map(p => ({...p, kind: 'prestation'}));
    const pipeline = S.candidatures
      .filter(cd => cd.consultantId === c.id && matchStatusAndType('candidature', cd.status))
      .map(pipelineItemFromCandidature).filter(Boolean);
    return { id: c.id, label: c.name, items: [...prests, ...pipeline] };
  });
}

// ─── LIST VIEW ────────────────────────────────────────────────────────────────
function renderList() {
  if (viewMode === 'clients') renderListClients();
  else renderListConsultants();
}

// ─── Ligne unifiée Opportunité / Mission ──────────────────────────────────────
// Une prestation et une opportunité (via une candidature) sont normalisées vers la même
// forme, pour tenir dans UNE seule chronologie (Statut/Type/Client/Dates/TJM/Occupation) —
// c'est ce qui permet de comparer d'un coup d'œil ce qui est en pipeline vs confirmé,
// au lieu de deux tableaux au format différent.
// Historique complet d'un type de modification de fin de mission ("1re prolongation au ...,
// 2e au ..."), pour l'infobulle de la ligne — la ligne elle-même n'affiche que la dernière
// (lastEndEvent()), jamais tout l'historique en clair (prendrait trop de place).
const ORDINALS = ['1re','2e','3e','4e','5e','6e','7e','8e','9e','10e'];
function missionEndHistoryText(p, type) {
  const events = (p.missionEvents || []).filter(e => e.type === type);
  if (events.length <= 1) return '';
  const label = type === 'prolongation' ? 'prolongation' : 'sortie anticipée';
  return events.map((e,i) => `${ORDINALS[i] || (i+1)+'e'} ${label} au ${fmtD(e.date)}`).join(', ');
}

function prestationToRow(p, viewMode) {
  const tjmCur = currentTjm(p);
  const hasRevision = p.tjmRevisions?.length > 0;

  // Pause et origine restent à côté du service (colonne large) ; prolongation/sortie anticipée
  // restent avec les dates, dont elles redéfinissent la fin (voir dateLine plus bas).
  const modifiers = [];
  const pause = activePause(p, todayStr());
  if (pause)
    modifiers.push(`<span class="exit-label">⏸ En pause${pause.resumeDate ? ` → reprise ${fmtD(pause.resumeDate)}` : ''}</span>`);

  const endEvt = lastEndEvent(p);
  let dateLine = `${fmtD(p.startDate)} → ${fmtD(p.endDate)}`;
  if (endEvt?.type === 'prolongation' || endEvt?.type === 'sortie_anticipee') {
    const cls   = endEvt.type === 'prolongation' ? 'ext-label' : 'exit-label';
    const arrow = endEvt.type === 'prolongation' ? '↗ Prolongé' : '↙ Sortie anticipée';
    const hist  = missionEndHistoryText(p, endEvt.type);
    dateLine   += `<div class="${cls}"${hist ? ` title="${hist}"` : ''}>${arrow} → ${fmtD(endEvt.date)}</div>`;
  }

  const status = prestationStatus(p);

  // Colonne "Restant" = jours restants jusqu'à la fin effective, avec le même code couleur que
  // l'ancienne alerte dédiée (fusionnées en une seule colonne) : rouge sous 30 jours, orange
  // entre 31 et 90 jours, neutre au-delà ou si déjà terminée. Même horizon de 90 jours que les
  // fins à 3 mois de l'Accueil (INTERCONTRAT_HORIZON_J).
  const daysToEnd = Math.round((new Date(effectiveEnd(p)+'T00:00:00') - new Date(todayStr()+'T00:00:00')) / 86400000);
  let restantColor = '';
  if (status === 'en_cours' && daysToEnd >= 0 && daysToEnd <= 90) {
    restantColor = daysToEnd <= 30 ? 'var(--red)' : 'var(--orange)';
  }
  const restantLine = daysToEnd >= 0
    ? `<span${restantColor ? ` style="color:${restantColor};font-weight:600"` : ''} title="Fin de mission le ${fmtD(effectiveEnd(p))}">${daysToEnd} j</span>`
    : '—';

  // Vue Client : la carte regroupe déjà par client — l'info qui varie ligne à ligne est le
  // consultant staffé (absente avant ce correctif, cf. opportuniteToRow() qui a toujours fait
  // ça correctement avec le titre du besoin). Vue Consultant : inverse, comportement historique
  // inchangé (la carte regroupe par consultant, l'info qui varie est le client).
  const consultant = S.consultants.find(c => c.id === p.consultantId);
  const clientLine = viewMode === 'clients' ? (consultant ? consultant.name : 'Consultant supprimé') : p.client;

  return {
    sortDate: p.startDate,
    statusClass: `pill-${status}`, statusLabel: statusLabel(status),
    typeClass: `nature-${p.nature||'mission'}`, typeLabel: natureLabel(p.nature),
    profilLine: p.titre || '',
    clientLine, whoLabel: clientLine, // whoLabel : version texte brut de clientLine, pour l'aria-label du bouton Modifier (clientLine peut contenir du HTML dans opportuniteToRow)
    subLine: [p.clientService, ...modifiers].filter(Boolean).join(' · '),
    dateLine,
    restantLine,
    valueLine: `${tjmCur.toLocaleString('fr-FR')} €/j${hasRevision?`<small>base: ${p.tjm.toLocaleString('fr-FR')} €</small>`:''}`,
    activiteLine: `${(p.fte||5)}/5`,
    onClick: `openSuiviDemande(S.prestations.find(x=>x.id==='${p.id}'), null)`,
  };
}

// Dates affichées d'une opportunité : la plage prévisionnelle si les 2 dates sont renseignées
// (même format que les prestations), sinon la date de création — un seul côté renseigné
// compte comme "absent" (pas plus traçable qu'une paire vide, cf. règle du Gantt).
function oppDateInfo(opp) {
  if (opp.startDate && opp.endDate)
    return { sortDate: opp.startDate, dateLine: `${fmtD(opp.startDate)} → ${fmtD(opp.endDate)}` };
  return { sortDate: opp.createdAt, dateLine: `Ouverte le ${fmtD(opp.createdAt)}` };
}

// Vue Client : une ligne par opportunité, tous ses candidats listés dans la sous-ligne.
function opportuniteToRow(opp, cands) {
  const candNames = cands.length
    ? cands.map(c => {
        const cons = S.consultants.find(x => x.id === c.consultantId);
        const color = c.status==='gagnee' ? 'var(--green)' : c.status==='perdue' ? 'var(--red)' : 'var(--text-dim)';
        const strike = c.status==='perdue' ? 'text-decoration:line-through;' : '';
        // Gagnée/perdue ne se distinguent pas que par la couleur (RGAA 3.1) : le ✓ et le barré
        // restent visibles même sans percevoir le vert/rouge.
        const prefix = c.status==='gagnee' ? '✓ ' : '';
        return `<span style="color:${color};${strike}">${prefix}${cons ? cons.name : 'Consultant supprimé'}</span>`;
      }).join(', ')
    : `<span style="color:var(--text-muted)">Aucun candidat</span>`;
  const { sortDate, dateLine } = oppDateInfo(opp);
  return {
    sortDate,
    statusClass: `pill-opp-${opp.status}`, statusLabel: opportuniteStatusLabel(opp.status),
    typeClass: 'nature-opportunite', typeLabel: 'Opportunité', originLine: '',
    profilLine: opp.titre || '',
    // "Qui" = les candidats (pas encore un consultant confirmé) — même principe que la
    // prestation en Vue Clients : la carte regroupe déjà par client, l'info qui varie ligne à
    // ligne est le(s) candidat(s), pas le titre du besoin (désormais dans profilLine).
    clientLine: candNames, whoLabel: opp.client,
    subLine: opp.clientService || '',
    dateLine,
    restantLine: '—', valueLine: '—', activiteLine: '—',
    onClick: `openSuiviDemande(null, S.opportunites.find(x=>x.id==='${opp.id}'))`,
  };
}

// Vue Consultants : une ligne par candidature de ce consultant (statut = le sien sur cette
// opportunité, pas le statut global de l'opportunité — c'est ça qui l'intéresse lui).
function candidatureToRow(cand) {
  const opp = S.opportunites.find(o => o.id === cand.opportuniteId);
  if (!opp) return null;
  return {
    statusClass: `pill-cand-${cand.status}`, statusLabel: candidatureStatusLabel(cand.status),
    typeClass: 'nature-opportunite', typeLabel: 'Opportunité', originLine: '',
    profilLine: opp.titre || '',
    clientLine: opp.client, whoLabel: opp.client,
    subLine: opp.clientService || '',
    ...oppDateInfo(opp),
    restantLine: '—', valueLine: '—', activiteLine: '—',
    onClick: `openSuiviDemande(null, S.opportunites.find(x=>x.id==='${opp.id}'))`,
  };
}

// whoHeader : libellé de la colonne "qui" — "Consultant" en Vue Clients (la carte regroupe déjà
// par client), "Client / Service" en Vue Consultants (la carte regroupe déjà par consultant).
function buildUnifiedTableHtml(items, whoHeader) {
  if (!items.length) return '';
  const header = `<div class="prest-header-row"><span>Statut</span><span>Type</span><span>Profil</span><span>${whoHeader}</span><span>Dates</span><span style="text-align:center">Restant</span><span style="text-align:right">TJM</span><span style="text-align:right">Occupation</span><span></span></div>`;
  const rows = items.slice().sort((a,b) => b.sortDate.localeCompare(a.sortDate)).map(it => `
    <div class="prest-row">
      <span class="status-pill ${it.statusClass}">${it.statusLabel}</span>
      <div class="prest-type">
        <span class="prest-type-label ${it.typeClass}">${it.typeLabel}</span>
        ${it.originLine||''}
      </div>
      <div class="prest-profil${it.profilLine?'':' prest-profil-empty'}">${it.profilLine||'<span style="color:var(--text-muted)">—</span>'}</div>
      <div class="prest-client">${it.clientLine}<small>${it.subLine||''}</small></div>
      <div class="prest-dates">${it.dateLine}</div>
      <div class="prest-restant">${it.restantLine}</div>
      <div class="prest-tjm">${it.valueLine}</div>
      <div class="prest-activite">${it.activiteLine}</div>
      <button class="btn-icon prest-edit" onclick="${it.onClick}" title="Modifier" aria-label="Modifier ${it.typeLabel} — ${it.whoLabel}">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      </button>
    </div>`).join('');
  return header + rows;
}

function renderListConsultants() {
  const el = document.getElementById('list-view');
  const prevScrollTop = el.scrollTop;
  el.innerHTML = '';
  const cons = filterCons ? S.consultants.filter(c=>c.id===filterCons) : S.consultants;

  cons.forEach(c => {
    const color = consColor(c.id);
    const items = [
      ...S.prestations.filter(p => p.consultantId === c.id && matchStatusAndType('prestation', prestationStatus(p))).map(p => prestationToRow(p, 'consultants')),
      // Une candidature gagnée a déjà sa continuité portée par la prestation qui en est issue
      // (repère "🔗 Issue d'une opportunité", voir prestationToRow()) — pas besoin d'une 2e ligne
      // pour la même histoire.
      ...S.candidatures.filter(cd => cd.consultantId === c.id && cd.status !== 'gagnee' && matchStatusAndType('candidature', cd.status)).map(candidatureToRow).filter(Boolean),
    ];

    const card = document.createElement('div');
    card.className = 'list-card';

    const rows = items.length
      ? buildUnifiedTableHtml(items, 'Client / Service')
      : `<div style="padding:14px 16px;font-size:var(--text-base);color:var(--text-muted)">Aucune prestation ni opportunité${(filterStatus!=='all'||filterType!=='all')?' pour ce filtre':''}</div>`;

    // En-tête teinté de la couleur du consultant (même teinte que son avatar, en plus léger : 14 en
    // hexa ≈ 8 % d'opacité, contre 22 ≈ 13 % pour l'avatar, qui reste ainsi visible par-dessus) —
    // relie visuellement la carte à son consultant (retour utilisateur 2026-12-10).
    card.innerHTML = `
      <div class="list-card-header" style="background:${color}14">
        <div class="avatar" style="background:${color}22;color:${color}">${initials(c.name)}</div>
        <div style="flex:1">
          <div style="font-size:var(--text-md);font-weight:600">${c.name}</div>
          <div style="font-size:var(--text-sm);color:var(--text-muted)">${c.role||''}</div>
        </div>
        <button class="btn-primary" style="padding:5px 10px;font-size:var(--text-sm)" onclick="openPrestModal(null,'${c.id}')">+ Prestation</button>
      </div>
      <div class="list-card-body">${rows}</div>`;
    el.appendChild(card);
  });

  el.scrollTop = prevScrollTop;
}

// ─── VUE LISTE — mode Clients (Opportunités + missions du client, 1 seul tableau) ─────
function renderListClients() {
  const el = document.getElementById('list-view');
  const prevScrollTop = el.scrollTop;
  el.innerHTML = '';

  const commercial = activeCommercial();
  const opps = filterCons
    ? S.opportunites.filter(o => S.candidatures.some(c => c.opportuniteId===o.id && c.consultantId===filterCons))
    : S.opportunites;
  const clients = [...new Set([
    ...opps.map(o => o.client),
    ...S.prestations
      .filter(p => !filterCons || p.consultantId === filterCons)
      .map(p => p.client),
  ])]
    .filter(client => !commercial || commercialOwnsClient(commercial, client))
    .sort((a,b) => a.localeCompare(b));

  if (!clients.length) {
    el.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:var(--text-base)">Aucun client${filterCons?' pour ce consultant':''}</div>`;
    return;
  }

  clients.forEach(client => {
    // Une opportunité "Gagnée" (o.status === 'pourvu') a déjà sa continuité portée par la
    // prestation qui en est issue (repère "🔗 Issue d'une opportunité", voir prestationToRow()) —
    // pas besoin d'une 2e ligne pour la même histoire.
    const clientOpps = opps.filter(o => o.client === client && o.status !== 'pourvu' && matchStatusAndType('opportunite', o.status));
    const clientPrests = S.prestations
      .filter(p => p.client === client && (!filterCons || p.consultantId === filterCons) && matchStatusAndType('prestation', prestationStatus(p)));
    const items = [
      ...clientOpps.map(opp => opportuniteToRow(opp, S.candidatures.filter(c => c.opportuniteId === opp.id))),
      ...clientPrests.map(p => prestationToRow(p, 'clients')),
    ];

    const card = document.createElement('div');
    card.className = 'list-card';

    const body = items.length
      ? buildUnifiedTableHtml(items, 'Consultant')
      : `<div style="padding:14px 16px;font-size:var(--text-base);color:var(--text-muted)">Aucune opportunité ni mission</div>`;

    card.innerHTML = `
      <div class="list-card-header">
        <div class="avatar" style="background:var(--surface2);color:var(--text-dim)">${initials(client)}</div>
        <div style="flex:1">
          <div style="font-size:var(--text-md);font-weight:600">${client}</div>
        </div>
        <button class="btn-primary" style="padding:5px 10px;font-size:var(--text-sm)" onclick="openOpportuniteModal(null,'${client}')">+ Opportunité</button>
      </div>
      <div class="list-card-body">${body}</div>`;
    el.appendChild(card);
  });

  el.scrollTop = prevScrollTop;
}

// ─── STATS VIEW — section builders ────────────────────────────────────────────

function buildKpiStrip(kd, kpiLabel, kpiWorkDays, prevKd, nextKd, nextQLabel, allOpps, cons, chartMonths, chartRangeLabel, focusIdx) {
  const forecastTitle = `Projection basée sur les prestations déjà planifiées pour ${nextQLabel} — pas une prévision statistique.`;
  function forecast(val, fmt) {
    return `<div class="stat-forecast" title="${forecastTitle}">→ ${nextQLabel} (prévision) : ${val !== null && val !== undefined ? fmt(val) : '—'}</div>`;
  }
  const occColor      = kd.occRate >= 80 ? 'var(--green)' : kd.occRate >= 50 ? 'var(--yellow)' : 'var(--red)';
  const hasFinData    = cons.some(c => c.coutComplet > 0 || c.coutCompletRevisions?.length > 0);

  function statusPill(label, color, bg) {
    return `<span class="status-pill" style="text-transform:none;letter-spacing:normal;font-weight:600;white-space:nowrap;background:${bg};color:${color}">${label}</span>`;
  }

  let alertHtml = '';
  let caStatusPill = '';
  if (hasFinData && kd.caCible > 0) {
    const ecart    = kd.ca - kd.caCible;
    const ecartPct = Math.round(Math.abs(ecart) / kd.caCible * 100);
    const ok       = ecart >= 0;
    const color    = ok ? 'var(--green)' : 'var(--orange)';
    const bg       = ok ? 'var(--green-soft)' : 'var(--orange-soft)';
    const msg = ok
      ? '<strong style="color:var(--green)">Objectif tarif dépassé</strong> · CA confirmé supérieur de ' + ecartPct + '% (' + Math.round(ecart).toLocaleString('fr-FR') + ' €) au tarif cible — marge 32% couverte.'
      : '<strong style="color:var(--orange)">Ecart vs objectif : ' + Math.round(-ecart).toLocaleString('fr-FR') + ' €</strong> (−' + ecartPct + '%) · En-dessous du tarif cible. Remonter les TJM ou signer le pipeline.';
    alertHtml = '<div style="background:' + bg + ';border:1px solid ' + color + ';border-radius:var(--radius);padding:10px 14px;margin-bottom:20px;font-size:var(--text-sm);display:flex;align-items:center;gap:10px">'
      + '<span style="font-size:var(--text-xl);flex-shrink:0">' + (ok ? '✓' : '→') + '</span>'
      + '<span>' + msg + '</span></div>';
    caStatusPill = statusPill((ok ? '✓ Objectif atteint +' : 'Sous objectif −') + ecartPct + '%', color, bg);
  } else {
    // Pas d'objectif chiffré saisi : à défaut, l'activité (taux d'occupation) sert de repère
    // pour dire si le trimestre est bien engagé commercialement.
    caStatusPill = kd.occRate >= 80 ? statusPill('Occupation soutenue', 'var(--green)', 'var(--green-soft)')
      : kd.occRate >= 50 ? statusPill('Occupation modérée', 'var(--yellow)', 'var(--yellow-soft)')
      : statusPill('Occupation faible', 'var(--red)', 'var(--red-soft)');
  }
  const caTrendBadge = trendBadge(kd.ca, prevKd.ca);

  const margeStatusPill = kd.margePctVal === null ? '' :
    kd.margePctVal >= 20 ? statusPill(`Marge saine · ${kd.margePctVal}%`, 'var(--green)', 'var(--green-soft)')
    : kd.margePctVal >= 10 ? statusPill(`Marge à surveiller · ${kd.margePctVal}%`, 'var(--yellow)', 'var(--yellow-soft)')
    : statusPill(`Marge faible · ${kd.margePctVal}%`, 'var(--red)', 'var(--red-soft)');
  const margeTrendBadge = kd.margePctVal === null ? '' : trendBadge(kd.margePctVal, prevKd.margePctVal);

  // Palette validée pour un fond sombre (script d'accessibilité de la skill dataviz : bande de
  // clarté, séparation daltonisme ΔE, contraste — tout passe sur le fond var(--surface) de l'app).
  // L'ordre des couleurs fait partie de la garantie d'accessibilité : ne pas le changer.
  // Chaque courbe a aussi un pointillé et une forme de repère propres, pour rester
  // distinguable même sans percevoir la couleur.
  // Graphique 1 "CA & Pipeline" : où on en est vs l'objectif commercial. Le pipeline vient
  // maintenant du vrai S.opportunites (TJM/dates optionnels saisis dès l'Opportunité).
  const caDefs = [
    { key: 'caPipeline', label: 'CA en négociation',         color: 'var(--chart-ca-pipeline)', dash: '0',        shape: 'circle',      always: true },
    { key: 'ca',         label: 'CA Confirmé',               color: 'var(--chart-ca-confirme)', dash: '2,3',       shape: 'diamond',     always: true },
    { key: 'caTotal',    label: 'CA Total prévisionnel',     color: 'var(--chart-ca-total)', dash: '9,3,2,3',   shape: 'triangle',    always: true },
    { key: 'caCible',    label: 'Objectif CA (Tarif Cible)', color: 'var(--chart-objectif)', dash: '1,4',       shape: 'triangleDown', always: false },
  ];
  // Graphique 2 "Marge & Rentabilité" : est-on rentable. Le CA Confirmé y est repris en repère
  // discret (même label, donc même bouton de légende que dans le graphique 1) pour donner du
  // sens à la masse salariale / marge brute sans dupliquer tout le pipeline commercial.
  const margeDefs = [
    { key: 'masseSalariale', label: 'Masse salariale', color: 'var(--chart-masse-salariale)', dash: '7,3',     shape: 'square', always: false },
    { key: 'margeVal',       label: 'Marge brute',     color: 'var(--chart-marge)', dash: '6,2,1,2', shape: 'cross',  always: false },
    { key: 'ca',             label: 'CA Confirmé',     color: 'var(--chart-ca-confirme)', dash: '2,3',     shape: 'diamond', always: true, reference: true },
  ];
  function toSeries(def) {
    return { label: def.label, color: def.color, dash: def.dash, shape: def.shape, reference: def.reference, values: chartMonths.map(m => m.d[def.key]) };
  }
  const caSeries = caDefs
    .filter(def => def.always || (hasFinData && (def.key !== 'caCible' || chartMonths.some(m => m.d.caCible > 0))))
    .map(toSeries);
  const margeSeries = margeDefs
    .filter(def => def.always || hasFinData)
    .map(toSeries);

  // Même échelle verticale (et donc même ligne des 0 €) dans les deux graphiques, pour qu'ils
  // restent comparables côte à côte — indépendamment des courbes masquées via la légende.
  const caMargeAllVals = [...caSeries, ...margeSeries].flatMap(s => s.values.filter(v => v !== null && v !== undefined));
  const caMargeYDomain = {
    yMax: Math.max(0, ...caMargeAllVals) * 1.15 || 1,
    yMin: Math.min(0, Math.min(...caMargeAllVals) * 1.15),
  };

  const div = document.createElement('div');
  div.innerHTML = `
    <h3 class="section-title" style="margin-top:0">
      Occupation · ${kpiLabel} · base ${kpiWorkDays} j/trimestre
    </h3>
    <div class="stats-grid" style="margin-bottom:20px">
      <div class="stat-card">
        <div class="stat-label-row"><span class="stat-label">Consultants en mission</span>${trendBadge(kd.missions.length, prevKd.missions.length)}</div>
        <div class="stat-value" style="color:var(--green)">${kd.missions.length}</div>
        <div class="stat-sub">sur ${kd.consCount} consultant${kd.consCount>1?'s':''} dans l'effectif · ${kpiLabel}</div>
        ${forecast(nextKd.missions.length, v => String(v))}
      </div>
      <div class="stat-card">
        <div class="stat-label-row"><span class="stat-label">Taux d'occupation</span>${trendBadge(kd.occRate, prevKd.occRate)}</div>
        <div class="stat-value" style="color:${occColor}">${kd.occRate}%</div>
        <div class="stat-sub">${kd.totalFte}/${kd.maxFte} j/sem. · 100% = tous en mission</div>
        ${forecast(nextKd.occRate, v => v+'%')}
      </div>
      <div class="stat-card">
        <div class="stat-label-row"><span class="stat-label">Tarif journalier moyen</span>${trendBadge(kd.avgTjm, prevKd.avgTjm)}</div>
        <div class="stat-value" style="color:var(--accent)">${kd.avgTjm ? kd.avgTjm.toLocaleString('fr-FR')+' €/j' : '—'}</div>
        <div class="stat-sub">TJM moyen facturé · missions en cours</div>
        ${forecast(nextKd.avgTjm, v => v.toLocaleString('fr-FR')+' €/j')}
      </div>
      <div class="stat-card">
        <div class="stat-label-row"><span class="stat-label">Opportunités ouvertes</span></div>
        <div class="stat-value" style="color:var(--blue)">${allOpps.length}</div>
        <div class="stat-sub">Ouvertes actuellement · vrai pipeline (Opportunités)</div>
      </div>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:32px;margin-bottom:10px">
      <h3 class="section-title" style="margin-top:0">
        Chiffre d'affaires & Marge · ${chartRangeLabel}
      </h3>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <div style="display:flex;gap:6px">
          <button class="period-tab ${chartMode==='1y'?'active':''}" onclick="setChartMode('1y')">1 an</button>
          <button class="period-tab ${chartMode==='3y'?'active':''}" onclick="setChartMode('3y')">3 ans</button>
          <button class="period-tab ${chartMode==='5y'?'active':''}" onclick="setChartMode('5y')">5 ans</button>
        </div>
        ${chartMode==='1y' ? `
        <div style="display:flex;align-items:center;gap:4px">
          <button class="btn-icon" style="font-size:var(--text-md);font-weight:700" onclick="navChartYear(-1)" title="Année précédente" aria-label="Année précédente">‹</button>
          <span style="font-size:var(--text-sm);font-weight:600;min-width:36px;text-align:center">${chartYear}</span>
          <button class="btn-icon" style="font-size:var(--text-md);font-weight:700" onclick="navChartYear(1)" title="Année suivante" aria-label="Année suivante">›</button>
        </div>` : ''}
      </div>
    </div>
    <div class="ca-marge-charts-grid" style="margin-bottom:14px">
      <div class="chart-container">
        <div class="chart-title ca-marge-chart-title" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <span>CA & Pipeline</span>
          <span style="display:inline-flex;align-items:center;gap:6px;text-transform:none;letter-spacing:normal;font-weight:400" title="État au ${new Date().toLocaleDateString('fr-FR')} · tendance vs trimestre précédent">
            ${caStatusPill}${caTrendBadge}
          </span>
        </div>
        <div id="ca-chart-wrap"></div>
      </div>
      <div class="chart-container">
        <div class="chart-title ca-marge-chart-title" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <span>Marge & Rentabilité</span>
          <span style="display:inline-flex;align-items:center;gap:6px;text-transform:none;letter-spacing:normal;font-weight:400" title="État au ${new Date().toLocaleDateString('fr-FR')} · tendance vs trimestre précédent">
            ${margeStatusPill}${margeTrendBadge}
          </span>
        </div>
        <div id="marge-chart-wrap"></div>
      </div>
    </div>
    ${alertHtml}`;

  div.querySelector('#ca-chart-wrap').appendChild(buildMultiLineChart(chartMonths, caSeries, focusIdx, caMargeYDomain));
  div.querySelector('#marge-chart-wrap').appendChild(buildMultiLineChart(chartMonths, margeSeries, focusIdx, caMargeYDomain));
  return div;
}

function buildOccTable(pData, cons, isCurPeriod, consOcc, occClass) {
  const thCells = pData.map(pd =>
    '<th scope="col" class="' + (isCurPeriod(pd)?'occ-cur':'') + '" title="' + pd.label + '">' + pd.short + '</th>'
  ).join('');

  const bodyRows = cons.map(c => {
    const color = consColor(c.id);
    const cc    = currentCoutComplet(c, new Date().toISOString().slice(0,10)) || null;
    const tc    = cc ? Math.round(cc * 1.32) : null;
    const cells = pData.map(pd => {
      const fte = consOcc(c.id, pd.start, pd.end);
      const cls = occClass(fte) + (isCurPeriod(pd) ? ' occ-cur' : '');
      return '<td class="' + cls + '">' + (fte>0 ? fte+'/5' : '—') + '</td>';
    }).join('');
    return '<tr>'
      + '<td style="white-space:nowrap"><div style="display:flex;align-items:center;gap:8px">'
      + '<div class="avatar" style="width:22px;height:22px;font-size:var(--text-2xs);background:' + color + '22;color:' + color + ';flex-shrink:0">' + initials(c.name) + '</div>'
      + '<span>' + c.name + '</span></div></td>'
      + '<td style="text-align:right;color:var(--orange)">' + (cc ? cc.toLocaleString('fr-FR')+' €' : '—') + '</td>'
      + '<td style="text-align:right;color:var(--purple);font-weight:600">' + (tc ? tc.toLocaleString('fr-FR')+' €' : '—') + '</td>'
      + cells + '</tr>';
  }).join('');

  function mkFootRow(lbl, lblStyle, cellFn) {
    const tdOpen = lblStyle ? '<td style="' + lblStyle + '">' : '<td>';
    return '<tr>' + tdOpen + lbl + '</td><td></td><td></td>'
      + pData.map(pd => '<td class="' + (isCurPeriod(pd)?'occ-cur':'') + '">' + cellFn(pd) + '</td>').join('')
      + '</tr>';
  }

  const footRows = [
    mkFootRow('Missions', '', pd => '<span style="font-weight:700">'+pd.d.missions.length+'</span>'),
    mkFootRow('Occupation', '', pd => {
      const col = pd.d.occRate>=80 ? 'var(--green)' : pd.d.occRate>=50 ? 'var(--yellow)' : 'var(--text-muted)';
      return '<span style="color:'+col+';font-weight:700">'+pd.d.occRate+'%</span>';
    }),
    mkFootRow('TJM moyen', '', pd => pd.d.avgTjm ? '<span style="color:var(--accent)">'+pd.d.avgTjm+'€</span>' : '—'),
    mkFootRow('Masse salariale', 'color:var(--orange)', pd => {
      return pd.d.masseSalariale>0 ? '<span style="color:var(--orange)">'+Math.round(pd.d.masseSalariale/1000)+'k€</span>' : '—';
    }),
    mkFootRow('CA Cible (TC)', 'color:var(--purple)', pd => {
      return pd.d.caCible>0 ? '<span style="color:var(--purple)">'+Math.round(pd.d.caCible/1000)+'k€</span>' : '—';
    }),
  ].join('');

  const div = document.createElement('div');
  div.className = 'chart-container';
  div.innerHTML = `
    <div class="chart-title">Taux d'occupation par période
      <span style="font-weight:400;color:var(--text-muted)">
        · <span class="occ-full" style="padding:1px 6px;border-radius:3px">5/5</span> plein temps
        · <span class="occ-4" style="padding:1px 6px;border-radius:3px">4/5</span>
        · <span class="occ-3" style="padding:1px 6px;border-radius:3px">3/5</span> partiel
        · <span class="occ-over" style="padding:1px 6px;border-radius:3px">⚠ sur-alloué</span>
        &nbsp;·&nbsp;<span style="color:var(--orange)">CC</span> = Coût complet/j
        &nbsp;·&nbsp;<span style="color:var(--purple)">TC</span> = Tarif cible/j (CC × 1,32)
      </span>
    </div>
    <div style="overflow-x:auto">
      <table class="occ-table">
        <thead><tr><th scope="col">Consultant</th><th scope="col" style="text-align:right;color:var(--orange)">CC (€/j)</th><th scope="col" style="text-align:right;color:var(--purple)">TC (€/j)</th>${thCells}</tr></thead>
        <tbody>${bodyRows}</tbody>
        <tfoot>${footRows}</tfoot>
      </table>
    </div>`;
  return div;
}

function buildFinTable(pData, wLabel, wPeriod, isCurPeriod) {
  function kEur(v) { return v >= 1000 ? Math.round(v/1000)+'k€' : Math.round(v)+'€'; }
  function pct(v)  { return v+'%'; }

  function finRow(label, color, vals, fmt) {
    const cells = vals.map((v, i) => {
      const col = typeof color === 'function' ? color(v) : color;
      return '<td class="' + (isCurPeriod(pData[i])?'occ-cur':'') + '" style="text-align:right;color:' + col + '">' + (v != null ? fmt(v) : '—') + '</td>';
    }).join('');
    return '<tr><td style="font-size:var(--text-sm);white-space:nowrap;color:var(--text-dim)">' + label + '</td>' + cells + '</tr>';
  }

  const thCells = pData.map(pd =>
    '<th scope="col" class="' + (isCurPeriod(pd)?'occ-cur':'') + '" style="text-align:right" title="' + pd.label + '">' + pd.short + '</th>'
  ).join('');

  const msRows = pData.some(pd => pd.d.masseSalariale > 0) ? [
    finRow('Masse salariale (coût employeur)', 'var(--orange)', pData.map(pd=>pd.d.masseSalariale||null), kEur),
    finRow('Marge brute dégagée',  v => v==null?'var(--text-muted)':v>=0?'var(--green)':'var(--red)', pData.map(pd=>pd.d.margeVal), kEur),
    finRow('Taux de marge',        v => v==null?'var(--text-muted)':v>=20?'var(--green)':v>=10?'var(--yellow)':'var(--red)', pData.map(pd=>pd.d.margePctVal), pct),
    finRow('Objectif CA (Tarif Cible)', 'var(--purple)', pData.map(pd=>pd.d.caCible||null), kEur),
  ] : [];

  const rows = [
    finRow('CA Confirmé (missions signées)',  'var(--green)',  pData.map(pd=>pd.d.ca||null), kEur),
    finRow('CA en négociation (pipeline)',    'var(--blue)',   pData.map(pd=>pd.d.caPipeline||null), kEur),
    finRow('CA Total prévisionnel',           'var(--yellow)', pData.map(pd=>pd.d.caTotal||null), kEur),
    ...msRows,
  ].join('');

  const div = document.createElement('div');
  div.className = 'chart-container';
  div.innerHTML = `
    <div class="chart-title">Suivi financier par période
      <span style="font-weight:400;color:var(--text-muted);margin-left:8px;font-size:var(--text-xs)">· base ${wLabel} j ouvrés/${wPeriod} (218 j/an)</span>
    </div>
    <div style="overflow-x:auto">
      <table class="occ-table">
        <thead><tr><th scope="col" style="min-width:200px">Indicateur</th>${thCells}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  return div;
}

function buildClientTable(curPD, cons, workDays) {
  const activeMissions = S.prestations.filter(p => {
    if (!cons.find(c => c.id === p.consultantId) || prestationStatus(p) !== 'en_cours') return false;
    const s = new Date(p.startDate + 'T00:00:00');
    const e = new Date(effectiveEnd(p) + 'T00:00:00');
    return s <= curPD.end && e >= curPD.start;
  });

  const byClient = {};
  activeMissions.forEach(p => {
    if (!byClient[p.client]) byClient[p.client] = { client: p.client, missions: [], consultants: new Set() };
    byClient[p.client].missions.push(p);
    byClient[p.client].consultants.add(p.consultantId);
  });

  const clientRows = Object.values(byClient)
    .sort((a, b) => b.missions.reduce((s,p)=>s+(p.fte||5),0) - a.missions.reduce((s,p)=>s+(p.fte||5),0));

  const tableRows = clientRows.map(cl => {
    const totalFte  = cl.missions.reduce((s,p)=>s+(p.fte||5), 0);
    const avgTjm    = Math.round(cl.missions.reduce((s,p)=>s+currentTjm(p), 0) / cl.missions.length);
    const ca        = cl.missions.reduce((s,p)=>s+currentTjm(p)*workDays*(p.fte||5)/5, 0);
    const natures   = [...new Set(cl.missions.map(p=>`<span class="prest-type-label nature-${p.nature||'mission'}">${natureLabel(p.nature)}</span>`))].join(' · ');
    const consNames = [...cl.consultants].map(id => {
      const c = S.consultants.find(x=>x.id===id);
      return c ? '<span style="background:'+consColor(id)+'22;color:'+consColor(id)+';padding:1px 6px;border-radius:10px;font-size:var(--text-2xs)">'+initials(c.name)+'</span>' : '';
    }).join(' ');
    return '<tr>'
      + '<td><strong>' + cl.client + '</strong></td>'
      + '<td>' + consNames + '</td>'
      + '<td style="text-align:center">' + cl.missions.length + '</td>'
      + '<td style="text-align:center;font-weight:600">' + totalFte + '/5</td>'
      + '<td>' + natures + '</td>'
      + '<td style="color:var(--accent);font-weight:700">' + avgTjm.toLocaleString('fr-FR') + ' €/j</td>'
      + '<td style="color:var(--yellow);font-weight:700">' + Math.round(ca).toLocaleString('fr-FR') + ' €</td>'
      + '</tr>';
  }).join('');

  const div = document.createElement('div');
  div.className = 'chart-container';
  div.innerHTML = '<div class="chart-title">Répartition par client · ' + curPD.label + '</div>'
    + (clientRows.length
      ? '<div style="overflow-x:auto"><table class="client-table"><thead><tr>'
        + '<th scope="col">Client</th><th scope="col">Consultants</th><th scope="col" style="text-align:center">Missions</th>'
        + '<th scope="col" style="text-align:center">FTE</th><th scope="col">Nature</th>'
        + '<th scope="col" style="text-align:right">TJM moy.</th><th scope="col" style="text-align:right">CA estimé</th>'
        + '</tr></thead><tbody>' + tableRows + '</tbody></table></div>'
      : '<div style="color:var(--text-muted);font-size:var(--text-base);padding:4px 0">Aucune mission active sur cette période</div>');
  return div;
}

// ─── STATS VIEW — orchestrateur ────────────────────────────────────────────────
// ─── INDICATEURS SLA / KPI / XLA (Statistiques) ───────────────────────────────
// Référentiel : INDICATEURS.md (une fiche par indicateur). Trois familles, chacune étiquetée :
// SLA = engagement de service avec seuil ; KPI = performance suivie dans le temps ; XLA =
// expérience, mesurée par les comportements (pas de notes : décision du 2026-12-10).
// Décision documentée dans decisions/indicateurs-commerciaux/. Fenêtre : 12 derniers mois
// glissants (indépendante du sélecteur "Échelle" : des taux calculés sur un seul trimestre
// porteraient sur trop peu d'affaires). Réactivité = réception de la demande (opp.receivedAt) →
// 1er envoi de CV/book, en heures CALENDAIRES (nuits et week-ends comptent : vendredi 17 h →
// lundi 9 h = 64 h). Objectif < 4 h, idéal ≤ 1 h 30.
const REACTIVITE_OBJECTIF_H  = 4;
const REACTIVITE_IDEAL_H     = 1.5;
const INTERCONTRAT_HORIZON_J = 90; // « 3 mois avant la date de sortie », une seule liste
const INTERCONTRAT_TOLERANCE_PCT = 3; // SLA intercontrat : objectif 0, tolérance ≤ 3 % par année civile

// Date locale 'YYYY-MM-DD' (toISOString() décalerait d'un jour à minuit en heure de Paris).
function localDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Jours → mois, 1 décimale à la française : 98 → "3,2 mois"
function fmtMois(days) { return (days / 30.44).toFixed(1).replace('.', ',') + ' mois'; }

function pushDateTime(p) { return p.time ? new Date(`${p.date}T${p.time}`) : null; }

// 1.5 → "1 h 30" ; 0.5 → "30 min" ; 64 → "2 j 16 h" (au-delà de 48 h, les jours se lisent mieux)
function fmtHeures(h) {
  const totalMin = Math.round(h * 60);
  if (totalMin < 60) return `${totalMin} min`;
  const hh = Math.floor(totalMin / 60), mm = totalMin % 60;
  if (hh < 48) return mm ? `${hh} h ${String(mm).padStart(2, '0')}` : `${hh} h`;
  return `${Math.floor(hh / 24)} j ${hh % 24} h`;
}

function buildIndicateurs(cons, commercial) {
  const now   = new Date();
  const since = new Date(now); since.setFullYear(since.getFullYear() - 1);
  const pct   = (a, b) => b ? Math.round(a / b * 100) : null;
  const fmtPct = v => v === null ? '—' : v + ' %';

  // Périmètre : mêmes filtres que le reste des Statistiques (consultant sélectionné, portefeuille
  // du commercial connecté). Date de référence = réception si connue, sinon date de saisie.
  const refDate = o => o.receivedAt ? new Date(o.receivedAt) : new Date(o.createdAt + 'T00:00:00');
  const opps = S.opportunites.filter(o =>
    o.createdAt &&
    (!filterCons || S.candidatures.some(cd => cd.opportuniteId === o.id && cd.consultantId === filterCons)) &&
    (!commercial || commercialOwnsClient(commercial, o.client)) &&
    refDate(o) >= since && refDate(o) <= now);

  const rows = opps.map(o => {
    const cands  = S.candidatures.filter(c => c.opportuniteId === o.id);
    const pushes = cands.flatMap(c => c.bookPushes || []);
    const timed  = pushes.map(pushDateTime).filter(Boolean).sort((a, b) => a - b);
    return {
      o, cands, hasPush: pushes.length > 0,
      allTimed: pushes.length > 0 && timed.length === pushes.length,
      firstPush: timed[0] || null,
      hasSout: cands.some(c => (c.soutenances || []).length > 0),
    };
  });

  // ── Réactivité : seules les demandes avec heure de réception ET heures d'envoi sont mesurées ;
  // les autres sont comptées à part (jamais de valeur inventée).
  const delays = [];
  let noReception = 0, noPushTime = 0;
  rows.forEach(r => {
    if (!r.hasPush) return;
    if (!r.o.receivedAt) { noReception++; return; }
    if (!r.allTimed) { noPushTime++; return; }
    const h = (r.firstPush - new Date(r.o.receivedAt)) / 3600000;
    if (h >= 0) delays.push(h);
  });
  const nIdeal = delays.filter(h => h <= REACTIVITE_IDEAL_H).length;
  const nObj   = delays.filter(h => h > REACTIVITE_IDEAL_H && h <= REACTIVITE_OBJECTIF_H).length;
  const nLate  = delays.filter(h => h > REACTIVITE_OBJECTIF_H).length;
  const sorted = delays.slice().sort((a, b) => a - b);
  const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;
  const okPct  = pct(nIdeal + nObj, delays.length);

  // Alerte : demandes ouvertes, reçues depuis plus de 4 h, sans aucun envoi.
  const late = rows
    .filter(r => r.o.status === 'ouvert' && r.o.receivedAt && !r.hasPush)
    .map(r => ({ o: r.o, h: (now - new Date(r.o.receivedAt)) / 3600000 }))
    .filter(x => x.h > REACTIVITE_OBJECTIF_H)
    .sort((a, b) => b.h - a.h);

  const seg = (n, color, label) => n ? `<span style="width:${pct(n, delays.length)}%;background:${color}" title="${label} : ${n}"></span>` : '';
  const reactiviteBody = delays.length ? `
      <div class="stat-value">${fmtPct(okPct)}</div>
      <div class="stat-sub">dans l'objectif (≤ 4 h) · délai médian ${fmtHeures(median)}</div>
      <div class="perf-stack" aria-hidden="true">${seg(nIdeal, 'var(--green)', '≤ 1 h 30')}${seg(nObj, 'var(--blue)', '1 h 30 à 4 h')}${seg(nLate, 'var(--red)', 'plus de 4 h')}</div>
      <ul class="perf-legend">
        <li><span class="perf-dot" style="background:var(--green)"></span>Idéal, ≤ 1 h 30 : <strong>${nIdeal}</strong> (${fmtPct(pct(nIdeal, delays.length))})</li>
        <li><span class="perf-dot" style="background:var(--blue)"></span>Objectif, 1 h 30 à 4 h : <strong>${nObj}</strong> (${fmtPct(pct(nObj, delays.length))})</li>
        <li><span class="perf-dot" style="background:var(--red)"></span>Hors objectif, > 4 h : <strong>${nLate}</strong> (${fmtPct(pct(nLate, delays.length))})</li>
      </ul>`
    : `<div class="stat-sub">Pas encore de demande mesurable : renseignez « Demande reçue le » sur l'opportunité et l'heure de chaque envoi de CV/book.</div>`;
  const excluded = [
    noReception ? `${noReception} sans heure de réception` : '',
    noPushTime  ? `${noPushTime} sans heure d'envoi` : '',
  ].filter(Boolean).join(', ');
  const lateList = late.length
    ? `<ul class="perf-list">${late.map(x => `
        <li class="perf-list-row">
          <span class="perf-list-main">${x.o.client}${x.o.titre ? ' · ' + x.o.titre : ''}</span>
          <span class="perf-muted">reçue il y a ${fmtHeures(x.h)}</span>
          <span class="status-pill pill-cand-perdue">Aucun envoi</span>
        </li>`).join('')}</ul>`
    : `<div class="stat-sub">Aucune demande ouverte sans envoi au-delà de 4 h.</div>`;

  // ── Entonnoir de conversion
  const nDem  = rows.length;
  const nPush = rows.filter(r => r.hasPush).length;
  const nSout = rows.filter(r => r.hasSout).length;
  const nWon  = rows.filter(r => r.o.status === 'pourvu').length;
  const nLost = rows.filter(r => r.o.status === 'abandonne').length;
  const souts = rows.flatMap(r => r.cands.flatMap(c => c.soutenances || []));
  const nVal  = souts.filter(s => s.resultat === 'validee').length;
  const nRef  = souts.filter(s => s.resultat === 'refusee').length;
  const step = (label, n, prev, prevLabel) => `
      <div class="perf-funnel-row">
        <span>${label}</span>
        <span class="perf-funnel-track"><span class="perf-funnel-bar" style="width:${nDem ? pct(n, nDem) : 0}%"></span></span>
        <span><strong>${n}</strong>${prev !== null ? ` <span class="perf-muted">(${fmtPct(pct(n, prev))} ${prevLabel})</span>` : ''}</span>
      </div>`;
  const funnelBody = nDem ? `
      ${step('Demandes reçues', nDem, null)}
      ${step('CV/book envoyé', nPush, nDem, 'des demandes')}
      ${step('Soutenance', nSout, nPush, 'des envois')}
      ${step('Gagnées', nWon, nSout, 'des soutenances')}
      <div class="stat-sub">Réussite en soutenance : <strong>${fmtPct(pct(nVal, nVal + nRef))}</strong> (${nVal} validée${nVal > 1 ? 's' : ''} sur ${nVal + nRef} avec résultat)<br>
      Taux de gain : <strong>${fmtPct(pct(nWon, nWon + nLost))}</strong> (${nWon} gagnée${nWon > 1 ? 's' : ''} sur ${nWon + nLost} affaire${nWon + nLost > 1 ? 's' : ''} close${nWon + nLost > 1 ? 's' : ''})</div>`
    : `<div class="stat-sub">Aucune demande sur les 12 derniers mois.</div>`;

  // ── Intercontrat à venir : mission en cours qui se termine dans les 3 mois. Couvert = une autre
  // mission prend le relais ; en cours de placement = une candidature est en attente ; sinon sans
  // solution. Un consultant qui quitte l'entreprise avant ou à cette date n'est pas concerné.
  const today   = todayStr();
  const horizon = new Date(today + 'T00:00:00'); horizon.setDate(horizon.getDate() + INTERCONTRAT_HORIZON_J);
  const ic = cons.map(c => {
    const prests  = S.prestations.filter(p => p.consultantId === c.id);
    const current = prests.filter(p => p.startDate <= today && effectiveEnd(p) >= today);
    if (!current.length) return null;
    const end = current.map(effectiveEnd).sort().pop();
    if (new Date(end + 'T00:00:00') > horizon) return null;
    if (c.dateSortie && c.dateSortie <= end) return null;
    const covered = prests.some(p => !current.includes(p) && effectiveEnd(p) > end);
    const placing = S.candidatures.some(cd => cd.consultantId === c.id && cd.status === 'en_attente');
    const days = Math.round((new Date(end + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
    return { c, end, days, state: covered ? 'couvert' : placing ? 'placement' : 'sans' };
  }).filter(Boolean).sort((a, b) => a.end.localeCompare(b.end));
  const stateTag = { couvert: ['pill-cand-gagnee', 'Couvert'], placement: ['pill-cand-en_attente', 'En cours de placement'], sans: ['pill-cand-perdue', 'Sans solution'] };
  const icBody = ic.length
    ? `<ul class="perf-list">${ic.map(x => `
        <li class="perf-list-row">
          <span class="perf-list-main">${x.c.name}</span>
          <span class="perf-muted">fin le ${fmtD(x.end)} · dans ${x.days} j</span>
          <span class="status-pill ${stateTag[x.state][0]}">${stateTag[x.state][1]}</span>
        </li>`).join('')}</ul>`
    : `<div class="stat-sub">Aucune fin de mission dans les 3 mois.</div>`;

  // Missions dans le périmètre (mêmes filtres que le reste des Statistiques)
  const prestScope = p => cons.some(c => c.id === p.consultantId) && (!commercial || commercialOwnsClient(commercial, p.client));
  const billable   = p => (p.nature || 'mission') !== 'projet_interne';
  const sinceStr   = localDateStr(since);
  const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
  const avgOf = arr => arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null;
  // Liste classée avec barre proportionnelle au plus grand ; le nombre est toujours écrit en clair.
  const rankList = (items, unit) => {
    const max = Math.max(1, ...items.map(x => x.n));
    return items.map(x => `
      <div class="perf-funnel-row">
        <span>${x.label}</span>
        <span class="perf-funnel-track"><span class="perf-funnel-bar" style="width:${Math.round(x.n / max * 100)}%"></span></span>
        <span><strong>${x.n}</strong> ${unit}${x.sub ? ` <span class="perf-muted">${x.sub}</span>` : ''}</span>
      </div>`).join('');
  };

  // ── SLA Intercontrat (année civile en cours) : jours ouvrés sans mission FACTURÉE (mission ou
  // forfait, hors pause client) ÷ jours ouvrés de présence dans l'effectif, absences retirées
  // (une demi-journée d'absence retire une demi-journée). Projet interne = intercontrat (non
  // facturé, décidé le 2026-12-10). Sert aussi à l'XLA « Intercontrat vécu » plus bas.
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const icByCons = cons.map(c => {
    const prests = S.prestations.filter(p => p.consultantId === c.id && billable(p));
    const d = new Date(yearStart);
    if (c.dateEntree && new Date(c.dateEntree + 'T00:00:00') > d) d.setTime(new Date(c.dateEntree + 'T00:00:00').getTime());
    const last = c.dateSortie && new Date(c.dateSortie + 'T00:00:00') < now ? new Date(c.dateSortie + 'T00:00:00') : now;
    let avail = 0, idle = 0;
    while (d <= last) {
      const wd = d.getDay();
      if (wd !== 0 && wd !== 6) {
        const dStr = localDateStr(d);
        const a = 1 - absenceFraction(c, dStr);
        if (a > 0) {
          avail += a;
          if (!prests.some(p => p.startDate <= dStr && effectiveEnd(p) >= dStr && !activePause(p, dStr))) idle += a;
        }
      }
      d.setDate(d.getDate() + 1);
    }
    return { c, avail, idle };
  });
  const icAvail = icByCons.reduce((s, x) => s + x.avail, 0);
  const icIdle  = icByCons.reduce((s, x) => s + x.idle, 0);
  const icRate  = icAvail ? icIdle / icAvail * 100 : null;
  const icState = icRate === null ? null : icRate === 0 ? ['pill-cand-gagnee', 'Objectif atteint']
    : icRate <= INTERCONTRAT_TOLERANCE_PCT ? ['pill-cand-en_attente', 'Dans la tolérance'] : ['pill-cand-perdue', 'Hors tolérance'];
  const icRateBody = icRate === null
    ? `<div class="stat-sub">Aucun consultant dans l'effectif cette année.</div>`
    : `<div class="stat-value">${icRate.toFixed(1).replace('.', ',')} %</div>
       <div class="stat-sub"><span class="status-pill ${icState[0]}">${icState[1]}</span></div>
       <div class="stat-sub">${Math.round(icIdle)} j d'intercontrat sur ${Math.round(icAvail)} j ouvrés de présence.<br>Objectif 0, tolérance ≤ ${INTERCONTRAT_TOLERANCE_PCT} %. Projets internes et pauses client comptés en intercontrat.</div>`;

  // ── KPI Opportunités : 12 derniers mois, mois par mois (pics de demande) + total par année
  const inScopeOpp = o => o.createdAt &&
    (!filterCons || S.candidatures.some(cd => cd.opportuniteId === o.id && cd.consultantId === filterCons)) &&
    (!commercial || commercialOwnsClient(commercial, o.client));
  const scopedOpps = S.opportunites.filter(inScopeOpp);
  const months = [];
  for (let i = 11; i >= 0; i--) { const m = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push({ y: m.getFullYear(), m: m.getMonth(), n: 0 }); }
  scopedOpps.forEach(o => { const r = refDate(o); const mm = months.find(x => x.y === r.getFullYear() && x.m === r.getMonth()); if (mm) mm.n++; });
  const maxMonth = Math.max(0, ...months.map(x => x.n));
  const peak = months.filter(x => x.n === maxMonth && maxMonth > 0);
  const monthName = x => new Date(x.y, x.m, 1).toLocaleDateString('fr-FR', { month: 'short' });
  const byYear = y => scopedOpps.filter(o => refDate(o).getFullYear() === y).length;
  const nOpen = scopedOpps.filter(o => o.status === 'ouvert').length;
  const oppChart = `
      <div class="perf-bars" role="img" aria-label="Opportunités par mois sur 12 mois : ${months.map(x => monthName(x) + ' ' + x.n).join(', ')}">
        ${months.map(x => `
          <div class="perf-bar-col${x.n === maxMonth && maxMonth > 0 ? ' is-peak' : ''}">
            <span class="perf-bar-value">${x.n}</span>
            <span class="perf-bar" style="height:${maxMonth ? (x.n / maxMonth * 6).toFixed(2) : 0}rem"></span>
            <span class="perf-bar-label">${monthName(x)}</span>
          </div>`).join('')}
      </div>
      <div class="stat-sub">${peak.length ? `Pic : ${peak.map(monthName).join(', ')} (${maxMonth} demande${maxMonth > 1 ? 's' : ''}). ` : ''}${now.getFullYear()} : ${byYear(now.getFullYear())} · ${now.getFullYear() - 1} : ${byYear(now.getFullYear() - 1)} · ${nOpen} ouverte${nOpen > 1 ? 's' : ''} aujourd'hui.</div>`;

  // ── KPI Commerciaux les plus actifs : nombre d'opportunités sur 12 mois (commercial attaché,
  // sinon propriétaire du portefeuille client, sinon « Non attribué »)
  const commercialOf = o => S.commerciaux.find(c => c.id === o.commercialId)?.name
    || S.commerciaux.find(c => commercialOwnsClient(c, o.client))?.name || 'Non attribué';
  const countBy = (arr, keyFn) => { const m = new Map(); arr.forEach(x => { const k = keyFn(x); m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n); };
  const commerciauxRank = countBy(opps, commercialOf);

  // ── KPI Clients les plus actifs : demandes + missions démarrées sur 12 mois (top 5)
  const prestsWindow = S.prestations.filter(p => prestScope(p) && p.startDate >= sinceStr && p.startDate <= today);
  const clientsMap = new Map();
  opps.forEach(o => { const k = o.client; const v = clientsMap.get(k) || { d: 0, m: 0 }; v.d++; clientsMap.set(k, v); });
  prestsWindow.forEach(p => { const k = p.client; const v = clientsMap.get(k) || { d: 0, m: 0 }; v.m++; clientsMap.set(k, v); });
  const clientsRank = [...clientsMap.entries()]
    .map(([label, v]) => ({ label, n: v.d + v.m, sub: `(${v.d} demande${v.d > 1 ? 's' : ''}, ${v.m} mission${v.m > 1 ? 's' : ''})` }))
    .sort((a, b) => b.n - a.n).slice(0, 5);

  // ── KPI Missions : en cours aujourd'hui + démarrées sur 12 mois
  const enCours = S.prestations.filter(p => prestScope(p) && p.startDate <= today && effectiveEnd(p) >= today);
  const missionsBody = `
      <div class="stat-value">${enCours.length}</div>
      <div class="stat-sub">en cours aujourd'hui (${enCours.filter(p => (p.nature || 'mission') === 'mission').length} mission${enCours.filter(p => (p.nature || 'mission') === 'mission').length > 1 ? 's' : ''}, ${enCours.filter(p => p.nature === 'forfait').length} forfait${enCours.filter(p => p.nature === 'forfait').length > 1 ? 's' : ''}, ${enCours.filter(p => p.nature === 'projet_interne').length} projet${enCours.filter(p => p.nature === 'projet_interne').length > 1 ? 's' : ''} interne${enCours.filter(p => p.nature === 'projet_interne').length > 1 ? 's' : ''})</div>
      <div class="stat-sub">${prestsWindow.length} démarrée${prestsWindow.length > 1 ? 's' : ''} sur les 12 derniers mois.</div>`;

  // ── KPI Durée moyenne : missions facturées terminées (toutes dates)
  const done = S.prestations.filter(p => prestScope(p) && billable(p) && effectiveEnd(p) < today);
  const renewed = p => (p.missionEvents || []).some(e => e.type === 'prolongation');
  const dPrevue  = avgOf(done.map(p => daysBetween(p.startDate, p.endDate)));
  const dReelle  = avgOf(done.map(p => daysBetween(p.startDate, effectiveEnd(p))));
  const dRenew   = avgOf(done.filter(renewed).map(p => daysBetween(p.startDate, effectiveEnd(p))));
  const dNoRenew = avgOf(done.filter(p => !renewed(p)).map(p => daysBetween(p.startDate, effectiveEnd(p))));
  const dureeBody = done.length ? `
      <ul class="perf-legend">
        <li>Prévue au départ : <strong>${fmtMois(dPrevue)}</strong></li>
        <li>Réelle (renouvellements et sorties compris) : <strong>${fmtMois(dReelle)}</strong></li>
        <li>Missions renouvelées : <strong>${dRenew === null ? '—' : fmtMois(dRenew)}</strong></li>
        <li>Jamais renouvelées : <strong>${dNoRenew === null ? '—' : fmtMois(dNoRenew)}</strong></li>
      </ul>
      <div class="stat-forecast">Sur ${done.length} mission${done.length > 1 ? 's' : ''} facturée${done.length > 1 ? 's' : ''} terminée${done.length > 1 ? 's' : ''}.</div>`
    : `<div class="stat-sub">Aucune mission facturée terminée pour l'instant.</div>`;

  // ── KPI Nature des profils : titres demandés (texte libre, regroupés sans tenir compte de la
  // casse ni des espaces) + nature des demandes, sur 12 mois
  const titres = new Map();
  opps.forEach(o => { const t = (o.titre || '').trim(); const k = t.toLowerCase() || '—'; const v = titres.get(k) || { label: t || 'Sans titre', n: 0 }; v.n++; titres.set(k, v); });
  const profilsRank = [...titres.values()].sort((a, b) => b.n - a.n).slice(0, 6);
  const natures = countBy(opps, o => o.nature ? natureLabel(o.nature) : 'Non renseignée');
  const profilsBody = opps.length ? `
      ${rankList(profilsRank, '')}
      <div class="stat-forecast">Nature : ${natures.map(x => `${x.label} ${x.n}`).join(' · ')}.<br>Titres en texte libre : « PO » et « Product Owner » comptent à part.</div>`
    : `<div class="stat-sub">Aucune demande sur les 12 derniers mois.</div>`;

  // ── XLA Renouvellement : missions facturées arrivées à leur fin initiale dans les 12 mois → part prolongée
  const atTerm = S.prestations.filter(p => prestScope(p) && billable(p) && p.endDate >= sinceStr && p.endDate <= today);
  const nRenewed = atTerm.filter(renewed).length;
  // ── XLA Sortie anticipée : missions facturées terminées dans les 12 mois → part sortie anticipée
  const endedWin = S.prestations.filter(p => prestScope(p) && billable(p) && effectiveEnd(p) >= sinceStr && effectiveEnd(p) <= today);
  const nEarly = endedWin.filter(p => lastEndEvent(p)?.type === 'sortie_anticipee').length;
  // ── XLA Clients récurrents : clients avec une demande sur 12 mois qui avaient déjà une demande
  // ou une mission avant
  const activeClients = [...new Set(opps.map(o => o.client))];
  const known = c => scopedOpps.some(o => o.client === c && refDate(o) < since) || S.prestations.some(p => p.client === c && p.startDate < sinceStr);
  const nRecurring = activeClients.filter(known).length;
  // ── XLA Intercontrat vécu : jours d'intercontrat par consultant depuis le 1er janvier
  const icLived = icByCons.filter(x => x.idle > 0).sort((a, b) => b.idle - a.idle);

  const xlaRate = (n, total, what) => total ? `
      <div class="stat-value">${pct(n, total)} %</div>
      <div class="stat-sub">${n} sur ${total} ${what}</div>` : `<div class="stat-sub">Pas encore de donnée sur les 12 derniers mois.</div>`;

  const tag = fam => `<span class="ind-tag ind-${fam.toLowerCase()}">${fam}</span>`;
  const card = (fam, label, body) => `
      <div class="stat-card">
        <div class="stat-label-row"><span class="stat-label">${label}</span>${tag(fam)}</div>
        ${body}
      </div>`;
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="section-title">Engagements de service ${tag('SLA')}</div>
    <div class="perf-grid">
      ${card('SLA', 'Réactivité · réception → 1er envoi · 12 mois', reactiviteBody + (excluded ? `<div class="stat-forecast">Non mesurées : ${excluded}.</div>` : ''))}
      ${card('SLA', 'Demandes en retard · aucun envoi après 4 h', lateList)}
      ${card('SLA', `Taux d'intercontrat · ${now.getFullYear()}`, icRateBody)}
      ${card('SLA', 'Intercontrat à venir · fin de mission dans les 3 mois', icBody)}
    </div>
    <div class="section-title">Performance ${tag('KPI')}</div>
    <div class="perf-grid">
      ${card('KPI', 'Opportunités par mois · 12 mois', oppChart)}
      ${card('KPI', 'Commerciaux les plus actifs · opportunités sur 12 mois', commerciauxRank.length ? `<div class="perf-funnel">${rankList(commerciauxRank, 'opp.')}</div>` : `<div class="stat-sub">Aucune demande sur les 12 derniers mois.</div>`)}
      ${card('KPI', 'Clients les plus actifs · 12 mois', clientsRank.length ? `<div class="perf-funnel">${rankList(clientsRank, '')}</div>` : `<div class="stat-sub">Aucune activité client sur les 12 derniers mois.</div>`)}
      ${card('KPI', 'Missions', missionsBody)}
      ${card('KPI', 'Durée moyenne des missions', dureeBody)}
      ${card('KPI', 'Nature des profils demandés · 12 mois', `<div class="perf-funnel">${profilsBody}</div>`)}
      ${card('KPI', 'Entonnoir de conversion · 12 mois', `<div class="perf-funnel">${funnelBody}</div>`)}
      ${clientDelaisCard(rows.flatMap(r => r.cands), 'Délai de réponse client · 12 mois')}
    </div>
    <div class="section-title">Expérience ${tag('XLA')}</div>
    <div class="perf-grid">
      ${card('XLA', 'Renouvellement · le client garde le consultant', xlaRate(nRenewed, atTerm.length, 'missions arrivées à leur fin prévue ont été prolongées'))}
      ${card('XLA', 'Sortie anticipée · la mission s\'arrête avant terme', xlaRate(nEarly, endedWin.length, 'missions terminées l\'ont été avant terme'))}
      ${card('XLA', 'Clients récurrents · le client revient', xlaRate(nRecurring, activeClients.length, 'clients actifs étaient déjà clients avant'))}
      ${card('XLA', `Intercontrat vécu · par consultant, ${now.getFullYear()}`, icLived.length
        ? `<div class="perf-funnel">${rankList(icLived.map(x => ({ label: x.c.name, n: Math.round(x.idle), sub: `(${(x.idle / x.avail * 100).toFixed(1).replace('.', ',')} %)` })), 'j')}</div>`
        : `<div class="stat-sub">Aucun jour d'intercontrat depuis le 1er janvier.</div>`)}
    </div>`;
  // Valeurs reprises par l'accueil (buildAccueil()), pour ne pas les recalculer autrement
  wrap.summary = { okPct, median, nMeasured: delays.length, icRate, icState, ic, late, cands: rows.flatMap(r => r.cands) };
  return wrap;
}

// ─── ACCUEIL (decisions/accueil-statistiques/) ──────────────────────────────────
// Haut de la page d'accueil (ex-Statistiques) : une phrase qui résume la situation, « À faire »
// (chaque ligne ouvre l'endroit où agir), puis 4 indicateurs clés. Tout est tiré des données,
// avec les mêmes filtres que le reste de la page (consultant choisi, portefeuille du commercial).
// Règles détaillées dans INDICATEURS.md, rubrique « Accueil ».
const RELANCE_J = 5;          // « À relancer » : CV envoyé sans réponse du client depuis 5 j ou plus
const CA_STABLE_PCT = 5;      // tendance du CA : écart de moins de 5 % = « stable »

// CA facturé sur un mois civil (m = 0..11, débordement d'année géré par Date)
function caForMonth(prests, y, m) {
  const endOf = (yy, mm) => new Date(yy, mm + 1, 0);
  return prests.reduce((s, p) => s + caAtDate(p, endOf(y, m)) - caAtDate(p, endOf(y, m - 1)), 0);
}

function buildAccueil(cons, commercial, summary) {
  const T = todayStr();
  const now = new Date();
  const fmtEur = v => Math.round(v).toLocaleString('fr-FR') + ' €';
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
  const inDays = d => d === 0 ? 'aujourd\'hui' : d === 1 ? 'demain' : `dans ${d} jours`;
  const billable = p => (p.nature || 'mission') !== 'projet_interne';
  const inPortfolio = client => !commercial || commercialOwnsClient(commercial, client);
  const employed = c => (!c.dateEntree || c.dateEntree <= T) && (!c.dateSortie || c.dateSortie >= T);
  const consName = id => S.consultants.find(c => c.id === id)?.name || 'Consultant supprimé';

  // ── Consultants : en mission facturée aujourd'hui (hors pause client), sinon intercontrat
  const currentOf = c => S.prestations.filter(p => p.consultantId === c.id && billable(p)
    && p.startDate <= T && effectiveEnd(p) >= T && !activePause(p, T));
  const inMission = cons.filter(c => employed(c) && currentOf(c).some(p => inPortfolio(p.client)));
  const idle = cons.filter(c => employed(c) && !currentOf(c).length);
  // Fin de mission de chaque consultant en mission + relais (même règle que l'intercontrat à venir)
  const ends = inMission.map(c => {
    const cur = currentOf(c).filter(p => inPortfolio(p.client));
    const end = cur.map(effectiveEnd).sort().pop();
    const prest = cur.find(p => effectiveEnd(p) === end);
    const covered = S.prestations.some(p => p.consultantId === c.id && !cur.includes(p) && effectiveEnd(p) > end);
    const placing = S.candidatures.some(cd => cd.consultantId === c.id && cd.status === 'en_attente');
    const days = daysBetweenStr(T, end);
    const relais = covered ? 'relais assuré' : placing ? 'placement en cours' : days <= INTERCONTRAT_HORIZON_J ? 'sans relais' : '';
    return { c, prest, end, days, relais };
  }).sort((a, b) => a.end.localeCompare(b.end));

  // ── CA : dernier mois terminé comparé au mois d'avant (le mois en cours est incomplet)
  const scoped = S.prestations.filter(p => cons.some(c => c.id === p.consultantId) && inPortfolio(p.client));
  const months = [];
  for (let i = 6; i >= 1; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ d, ca: caForMonth(scoped, d.getFullYear(), d.getMonth()) });
  }
  const last = months[months.length - 1], prev = months[months.length - 2];
  const monthName = d => d.toLocaleDateString('fr-FR', { month: 'long' });
  const delta = prev.ca > 0 ? (last.ca - prev.ca) / prev.ca * 100 : null;
  const trend = delta === null ? null : Math.abs(delta) < CA_STABLE_PCT ? 'stable'
    : delta > 0 ? `en hausse de ${Math.round(delta)} %` : `en baisse de ${Math.round(-delta)} %`;
  const caSentence = last.ca === 0 && prev.ca > 0 ? `<strong>Aucun CA en ${monthName(last.d)}</strong>, contre ${fmtEur(prev.ca)} en ${monthName(prev.d)}.`
    : trend === 'stable' ? `Le CA de ${monthName(last.d)} est <strong>stable</strong> par rapport à ${monthName(prev.d)}.`
    : trend ? `Le CA de ${monthName(last.d)} est <strong>${trend}</strong> par rapport à ${monthName(prev.d)}.`
    : last.ca > 0 ? `Le CA de ${monthName(last.d)} s'élève à <strong>${fmtEur(last.ca)}</strong>.` : '';

  // ── La phrase : formulée pour une personne quand la page est limitée à un consultant
  const profileName = currentProfile?.type === 'commercial' ? S.commerciaux.find(c => c.id === currentProfile.id)?.name
    : currentProfile?.type === 'consultant' ? consName(currentProfile.id) : '';
  const firstName = (profileName || '').split(' ')[0];
  const parts = [];
  if (cons.length === 1) {
    const me = currentProfile?.type === 'consultant' && currentProfile.id === cons[0].id;
    const subj = me ? 'vous êtes' : `${cons[0].name} est`;
    const e = ends[0];
    if (e) parts.push(`${subj} <strong>en mission chez ${e.prest.client}</strong> jusqu'au ${fmtD(e.end)}, ${inDays(e.days)}${e.relais ? ` (${e.relais})` : ''}.`);
    else if (idle.length) parts.push(`${subj} <strong>en intercontrat</strong>.`);
  } else {
    const where = commercial ? ' chez vos clients' : '';
    const free = idle.length ? (commercial ? `, et ${plural(idle.length, 'consultant disponible', 'consultants disponibles')} dans l'équipe` : ` et ${idle.length} en intercontrat`) : '';
    parts.push(inMission.length
      ? `vous avez <strong>${plural(inMission.length, 'consultant en mission', 'consultants en mission')}</strong>${where}${free}.`
      : `vous n'avez <strong>aucun consultant en mission</strong>${where}${free}.`);
    const next = ends.slice(0, 2).map(e => `<strong>${e.c.name} ${inDays(e.days)}</strong>${e.relais ? `, ${e.relais}` : ''}`);
    if (next.length) parts.push(`${next.length > 1 ? 'Les prochaines fins' : 'La prochaine fin'} : ${next.join(', et ')}.`);
  }
  if (caSentence) parts.push(caSentence);
  const scopeLabel = commercial ? 'Votre portefeuille client'
    : currentProfile?.type === 'consultant' ? 'Vos missions'
    : cons.length === 1 ? `Limité à ${cons[0].name}` : 'Toute l\'équipe';

  // ── À faire, du plus urgent au moins urgent
  const oppInScope = o => inPortfolio(o.client) && (!filterCons || S.candidatures.some(cd => cd.opportuniteId === o.id && cd.consultantId === filterCons));
  const todo = [];
  summary.late.forEach(x => todo.push({ pill: ['pill-cand-perdue', 'En retard'],
    title: `${x.o.client}${x.o.titre ? ' · ' + x.o.titre : ''}`,
    text: `Reçue il y a ${fmtHeures(x.h)}, aucun CV envoyé. Objectif : moins de ${REACTIVITE_OBJECTIF_H} h.`,
    action: 'Envoyer un CV', onclick: `accueilOpenOpp('${x.o.id}')` }));
  S.candidatures.forEach(cd => {
    const o = S.opportunites.find(x => x.id === cd.opportuniteId);
    const first = (cd.bookPushes || []).map(p => p.date).sort()[0];
    if (!o || o.status !== 'ouvert' || cd.status !== 'en_attente' || !first || (cd.soutenances || []).length) return;
    if (!oppInScope(o) || (filterCons && cd.consultantId !== filterCons)) return;
    const d = daysBetweenStr(first, T);
    if (d >= RELANCE_J) todo.push({ pill: ['pill-arrivee', 'À relancer'], title: `${o.client} · ${consName(cd.consultantId)}`,
      text: `CV envoyé il y a ${d} jours, pas de réponse du client.`, action: 'Voir la candidature', onclick: `accueilOpenOpp('${o.id}')` });
  });
  ends.filter(e => e.days <= INTERCONTRAT_HORIZON_J && e.relais !== 'relais assuré').forEach(e => todo.push({
    pill: e.relais === 'sans relais' ? ['pill-cand-perdue', 'Sans relais'] : ['pill-arrivee', 'Fin proche'],
    title: `${e.c.name} · fin le ${fmtD(e.end)}`,
    text: `${inDays(e.days).replace(/^./, ch => ch.toUpperCase())}. ${e.relais === 'sans relais' ? 'Aucune candidature en cours.' : 'Une candidature en cours, aucun relais confirmé.'}`,
    action: 'Voir la mission', onclick: `accueilOpenPrest('${e.prest.id}')` }));
  S.opportunites.filter(o => o.status === 'ouvert' && !o.receivedAt && oppInScope(o)).forEach(o => todo.push({
    pill: ['pill-cand-en_attente', 'À compléter'], title: `${o.client}${o.titre ? ' · ' + o.titre : ''}`,
    text: 'Date de réception inconnue : la réactivité n\'est pas mesurée.',
    action: 'Renseigner la réception', onclick: `journalEditReception('${o.id}')` }));

  // ── Indicateurs clés
  const tag = fam => `<span class="ind-tag ind-${fam.toLowerCase()}">${fam}</span>`;
  const maxCa = Math.max(1, ...months.map(m => m.ca));
  const shortMonth = d => d.toLocaleDateString('fr-FR', { month: 'short' });
  const cards = `
    <div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">Réactivité · 12 mois</span>${tag('SLA')}</div>
      <div class="stat-value">${summary.okPct !== null ? summary.okPct + ' %' : '—'}</div>
      <div class="stat-sub">${summary.nMeasured ? `des demandes avec un 1er CV en moins de ${REACTIVITE_OBJECTIF_H} h · médiane ${fmtHeures(summary.median)}` : 'pas encore de demande mesurée'}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">Intercontrat · ${now.getFullYear()}</span>${tag('SLA')}</div>
      <div class="stat-value">${summary.icRate !== null ? summary.icRate.toFixed(1).replace('.', ',') + ' %' : '—'}</div>
      <div class="stat-sub">${summary.icState ? `<span class="status-pill ${summary.icState[0]}">${summary.icState[1]}</span> ` : ''}objectif 0, au plus ${INTERCONTRAT_TOLERANCE_PCT} %</div>
    </div>
    <div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">CA · ${monthName(last.d)}</span>${tag('KPI')}</div>
      <div class="stat-value">${fmtEur(last.ca)}</div>
      <div class="stat-sub">${trend ? `${trend.replace(/^./, ch => ch.toUpperCase())} par rapport à ${monthName(prev.d)} (${fmtEur(prev.ca)})` : 'pas de mois précédent à comparer'}</div>
      <div class="home-spark" role="img" aria-label="CA mensuel : ${months.map(m => `${shortMonth(m.d)} ${fmtEur(m.ca)}`).join(', ')}">
        ${months.map((m, i) => `<div><i${i === months.length - 1 ? ' class="last"' : ''} style="height:${Math.round(m.ca / maxCa * 100)}%"></i><small>${shortMonth(m.d)}</small></div>`).join('')}
      </div>
    </div>
    ${clientDelaisCard(summary.cands, 'Réponse du client · 12 mois')}`;

  const el = document.createElement('section');
  el.className = 'home';
  el.setAttribute('aria-label', 'Accueil');
  el.innerHTML = `
    <div class="home-hero">
      <span class="home-hello">Bonjour${firstName ? ' ' + firstName : ''},</span>
      <p class="home-text">${parts.join(' ') || 'aucune donnée à résumer pour l\'instant.'}</p>
      <span class="home-scope">${scopeLabel} · mis à jour à l'ouverture de la page</span>
    </div>
    <div class="home-block">
      <div class="home-block-head"><h2 class="section-title">À faire</h2>${todo.length ? `<span class="home-count">${plural(todo.length, 'point', 'points')}, du plus urgent au moins urgent</span>` : ''}</div>
      ${todo.length ? `<ul class="home-todo">${todo.map(t => `
        <li>
          <span class="status-pill ${t.pill[0]}">${t.pill[1]}</span>
          <span class="home-todo-what"><b>${t.title}</b><span>${t.text}</span></span>
          <button type="button" class="of-link-btn" onclick="${t.onclick}">${t.action}</button>
        </li>`).join('')}</ul>` : `<p class="home-done">Tout est à jour.</p>`}
    </div>
    <div class="home-block">
      <div class="home-block-head"><h2 class="section-title">Indicateurs clés</h2></div>
      <div class="of-kpis-grid">${cards}</div>
    </div>`;
  return el;
}
function accueilOpenOpp(oppId) {
  const opp = S.opportunites.find(o => o.id === oppId);
  if (opp) openSuiviDemande(null, opp);
}
function accueilOpenPrest(prestId) {
  const prest = S.prestations.find(p => p.id === prestId);
  if (prest) openSuiviDemande(prest, null);
}

function renderStats() {
  const root = document.getElementById('stats-view');
  const prevScrollTop = root.querySelector('.stats-scroll')?.scrollTop || 0;
  root.innerHTML = '';

  const today = new Date();
  const curY  = today.getFullYear();
  const curQ  = Math.floor(today.getMonth() / 3);
  const cons  = filterCons ? S.consultants.filter(c=>c.id===filterCons) : S.consultants;

  const scroll = document.createElement('div');
  scroll.className = 'stats-scroll';
  root.appendChild(scroll);

  // ── Calcul des périodes ────────────────────────────────────────────────────
  function getPeriods() {
    if (statsPeriod === 'quarterly') {
      const labels    = ['Q1','Q2','Q3','Q4'];
      const mStarts   = [0,3,6,9], mEnds = [2,5,8,11], mLastDays = [31,30,30,31];
      return labels.map((lbl, i) => ({
        label: lbl + ' ' + curY, short: lbl, qi: i,
        start: new Date(curY, mStarts[i], 1),
        end:   new Date(curY, mEnds[i], mLastDays[i], 23, 59, 59),
      }));
    }
    const n = statsPeriod === '5y' ? 5 : 10;
    const startY = curY - Math.floor(n * 0.4);
    return Array.from({length: n}, (_, i) => {
      const y = startY + i;
      return { label: String(y), short: String(y), qi: null, start: new Date(y,0,1), end: new Date(y,11,31,23,59,59) };
    });
  }

  function isCurPeriod(p) {
    return statsPeriod === 'quarterly' ? p.qi === curQ : p.label === String(curY);
  }

  // ── Calcul des données ─────────────────────────────────────────────────────
  function overlaps(prest, pStart, pEnd) {
    const s = new Date(prest.startDate + 'T00:00:00');
    const e = new Date(effectiveEnd(prest) + 'T00:00:00');
    return s <= pEnd && e >= pStart;
  }

  // Commercial connecté : les Statistiques (CA, marge, pipeline) ne reflètent alors que son
  // portefeuille client (commercialOwnsClient()), même logique que la restriction par
  // consultant déjà appliquée ci-dessous via `cons`.
  const commercial = activeCommercial();

  function activeIn(pStart, pEnd, statusFilter) {
    return S.prestations.filter(p =>
      cons.find(c=>c.id===p.consultantId) &&
      (!commercial || commercialOwnsClient(commercial, p.client)) &&
      (statusFilter ? prestationStatus(p) === statusFilter : prestationStatus(p) !== 'terminee') &&
      overlaps(p, pStart, pEnd)
    );
  }

  // Vrai pipeline (S.opportunites) : une opportunité sans TJM ou sans les 2 dates n'est pas
  // chiffrable pour une période donnée — même règle que les barres pipeline du Gantt.
  function overlapsOpp(o, pStart, pEnd) {
    const s = new Date(o.startDate + 'T00:00:00');
    const e = new Date(o.endDate + 'T00:00:00');
    return s <= pEnd && e >= pStart;
  }
  function oppsActiveIn(pStart, pEnd) {
    return S.opportunites.filter(o =>
      o.status === 'ouvert' && o.tjm && o.startDate && o.endDate &&
      (!filterCons || S.candidatures.some(cd => cd.opportuniteId===o.id && cd.consultantId===filterCons)) &&
      (!commercial || commercialOwnsClient(commercial, o.client)) &&
      overlapsOpp(o, pStart, pEnd)
    );
  }

  // Consultants qui font partie de l'effectif à un instant du période donnée (date d'entrée
  // atteinte, et pas encore sorti). Sans date d'entrée renseignée (anciennes fiches), on
  // considère le consultant toujours présent, pour rester rétrocompatible.
  function employedIn(pStart, pEnd) {
    return cons.filter(c => {
      if (c.dateEntree) {
        const entree = new Date(c.dateEntree + 'T00:00:00');
        if (entree > pEnd) return false;
      }
      if (c.dateSortie) {
        const sortie = new Date(c.dateSortie + 'T23:59:59');
        if (sortie < pStart) return false;
      }
      return true;
    });
  }

  function periodData(pStart, pEnd, wDaysOverride) {
    const wDays      = wDaysOverride ?? (statsPeriod === 'quarterly' ? 55 : 218);
    const pEndStr    = pEnd.toISOString().slice(0,10);
    const consInPeriod = employedIn(pStart, pEnd);
    const missions   = activeIn(pStart, pEnd, 'en_cours');
    const opps       = oppsActiveIn(pStart, pEnd);
    const totalFte   = missions.reduce((s,p) => s+(p.fte||5), 0);
    const maxFte     = consInPeriod.length * 5;
    const occRate    = maxFte > 0 ? Math.round(totalFte/maxFte*100) : 0;
    // TJM moyen : seulement les missions (régie) — un forfait n'a pas de TJM réel une fois son
    // prix fixé une fois pour toute la prestation, un projet interne n'en a jamais eu de pertinent.
    const tjmMissions = missions.filter(p => (p.nature||'mission') === 'mission');
    const avgTjm     = tjmMissions.length ? Math.round(tjmMissions.reduce((s,p)=>s+currentTjm(p),0)/tjmMissions.length) : null;
    // CA : sensible à la nature. Mission → réduit par les pauses/absences réelles sur la période.
    // Forfait → prix fixé à l'avance, jamais réduit, proratisé sur la durée totale de
    // l'engagement. Projet interne → 0, ce n'est pas une vente mais un investissement.
    const ca = missions.reduce((s,p) => {
      const nature = p.nature || 'mission';
      if (nature === 'projet_interne') return s;
      if (nature === 'forfait') {
        const totalWD = workingDays(new Date(p.startDate+'T00:00:00'), new Date(effectiveEnd(p)+'T00:00:00'));
        return totalWD > 0 ? s + (p.prixForfait||0) * (wDays/totalWD) : s;
      }
      const consultant = cons.find(c => c.id === p.consultantId);
      const frac = unavailableFraction(p, consultant, pStart, pEnd);
      return s + currentTjm(p) * wDays * (1-frac) * (p.fte||5)/5;
    }, 0);
    const caPipeline = opps.reduce((s,o) => s+o.tjm*wDays*(o.fte||5)/5, 0);
    const masseSalariale = consInPeriod.reduce((s,c) => {
      const cc = currentCoutComplet(c, pEndStr);
      return cc > 0 ? s + cc*wDays : s;
    }, 0);
    const caCible    = missions.reduce((s,p) => {
      const c  = cons.find(x=>x.id===p.consultantId);
      const cc = c ? currentCoutComplet(c, pEndStr) : 0;
      return cc > 0 ? s + cc*1.32*wDays*(p.fte||5)/5 : s;
    }, 0);
    const margeVal    = masseSalariale > 0 ? ca - masseSalariale : null;
    const margePctVal = (margeVal !== null && ca > 0) ? Math.round(margeVal/ca*100) : null;
    return { missions, opps, totalFte, maxFte, consCount: consInPeriod.length, occRate, avgTjm, ca, caPipeline, caTotal: ca+caPipeline, masseSalariale, caCible, margeVal, margePctVal };
  }

  function consOcc(consultantId, pStart, pEnd) {
    return S.prestations
      .filter(p => p.consultantId===consultantId && prestationStatus(p)==='en_cours' && overlaps(p,pStart,pEnd))
      .reduce((sum,p) => sum+(p.fte||5), 0);
  }

  function occClass(fte) {
    if (fte===0) return 'occ-empty';
    if (fte>=6)  return 'occ-over';
    if (fte===5) return 'occ-full';
    if (fte===4) return 'occ-4';
    return 'occ-3';
  }

  // ── Données pré-calculées ──────────────────────────────────────────────────
  const pData   = getPeriods().map(p => ({ ...p, d: periodData(p.start, p.end) }));
  const curPD   = pData.find(isCurPeriod) || pData[pData.length - 1];
  const kd      = curPD.d;
  const wDays   = statsPeriod === 'quarterly' ? 55 : 218;
  const wLabel  = String(wDays);
  const wPeriod = statsPeriod === 'quarterly' ? 'trimestre' : 'an';
  // Instantané "à aujourd'hui" du vrai pipeline (une opportunité n'a pas de période d'activité
  // fiable comme une prestation — ses dates prévisionnelles sont optionnelles). Filtré par
  // consultant seulement si un filtre précis est actif (sinon une opportunité sans candidat
  // pour l'instant disparaîtrait à tort de la vue "tous les consultants").
  const allOpps = S.opportunites.filter(o => o.status === 'ouvert'
    && (!filterCons || S.candidatures.some(cd => cd.opportuniteId === o.id && cd.consultantId === filterCons)));

  // Trimestre en cours — indépendant du sélecteur "Échelle" ci-dessus, sert uniquement aux 4 indicateurs du haut
  const MONTH_SHORT = ['Jan','Fév','Mar','Avr','Mai','Juin','Juil','Août','Sep','Oct','Nov','Déc'];
  function quarterBounds(year, q) {
    const starts = [0,3,6,9], ends = [2,5,8,11], lastDays = [31,30,30,31];
    return { start: new Date(year, starts[q], 1), end: new Date(year, ends[q], lastDays[q], 23,59,59) };
  }
  const curQBounds  = quarterBounds(curY, curQ);
  const kpiKd       = periodData(curQBounds.start, curQBounds.end, workingDays(curQBounds.start, curQBounds.end));
  const kpiLabel    = ['Q1','Q2','Q3','Q4'][curQ] + ' ' + curY;
  const kpiWorkDays = workingDays(curQBounds.start, curQBounds.end);
  const prevQ       = curQ === 0 ? 3 : curQ - 1;
  const prevQYear   = curQ === 0 ? curY - 1 : curY;
  const prevQBounds = quarterBounds(prevQYear, prevQ);
  const kpiPrevKd   = periodData(prevQBounds.start, prevQBounds.end, workingDays(prevQBounds.start, prevQBounds.end));

  // Trimestre à venir — projection basée sur les prestations déjà planifiées à date (pas une vraie prévision statistique)
  const nextQ       = curQ === 3 ? 0 : curQ + 1;
  const nextQYear   = curQ === 3 ? curY + 1 : curY;
  const nextQBounds = quarterBounds(nextQYear, nextQ);
  const kpiNextKd   = periodData(nextQBounds.start, nextQBounds.end, workingDays(nextQBounds.start, nextQBounds.end));
  const nextQLabel  = ['Q1','Q2','Q3','Q4'][nextQ] + ' ' + nextQYear;

  // Graphique "Chiffre d'affaires & Marge" — navigation indépendante (chartMode / chartYear / chartFocusIdx),
  // séparée à la fois du sélecteur "Échelle" (ci-dessus) et du trimestre fixe des indicateurs (ci-dessus).
  function monthBucket(y, m) {
    const start = new Date(y, m, 1);
    const end   = new Date(y, m + 1, 0, 23, 59, 59);
    return { label: MONTH_SHORT[m] + ' ' + y, short: MONTH_SHORT[m], start, end, d: periodData(start, end, workingDays(start, end)) };
  }
  function semesterBucket(y, s) {
    const startMonth = s * 6;
    const start = new Date(y, startMonth, 1);
    const end   = new Date(y, startMonth + 6, 0, 23, 59, 59);
    return { label: (s===0?'S1 ':'S2 ')+y, short: (s===0?'S1':'S2')+" '"+String(y).slice(2), start, end, d: periodData(start, end, workingDays(start, end)) };
  }
  let chartMonths, chartRangeLabel;
  if (chartMode === '1y') {
    chartMonths = Array.from({length: 12}, (_, i) => monthBucket(chartYear, i));
    chartRangeLabel = String(chartYear);
  } else {
    const nY = chartMode === '3y' ? 3 : 5;
    const startY = curY - nY + 1;
    chartMonths = [];
    for (let y = startY; y <= curY; y++) { chartMonths.push(semesterBucket(y, 0)); chartMonths.push(semesterBucket(y, 1)); }
    chartRangeLabel = startY + '–' + curY;
  }
  const autoFocusIdx = chartMonths.findIndex(m => today >= m.start && today <= m.end);
  const focusIdx = (chartFocusIdx !== null && chartFocusIdx < chartMonths.length)
    ? chartFocusIdx
    : (autoFocusIdx >= 0 ? autoFocusIdx : chartMonths.length - 1);

  // ── Rendu ──────────────────────────────────────────────────────────────────
  // Accueil en tête (phrase, À faire, indicateurs clés), puis les statistiques complètes
  const indicateurs = buildIndicateurs(cons, commercial);
  scroll.appendChild(buildAccueil(cons, commercial, indicateurs.summary));
  scroll.appendChild(buildKpiStrip(kpiKd, kpiLabel, kpiWorkDays, kpiPrevKd, kpiNextKd, nextQLabel, allOpps, cons, chartMonths, chartRangeLabel, focusIdx));
  scroll.appendChild(indicateurs);

  // Le sélecteur "Échelle" est placé juste ici, au-dessus des 5 sections qu'il pilote
  // (tableaux d'occupation/financier + les 3 graphiques ci-dessous) — les indicateurs et le
  // graphique CA & Marge au-dessus ont chacun leur propre navigation, indépendante de celui-ci.
  const detailHeader = document.createElement('div');
  detailHeader.className = 'section-title';
  detailHeader.textContent = 'Détail par période';
  scroll.appendChild(detailHeader);

  const toolbar = document.createElement('div');
  toolbar.className = 'stats-toolbar';
  toolbar.style.cssText = 'border-bottom:none;padding:0 0 14px 0;background:none';
  toolbar.innerHTML = `
    <span class="form-label" style="margin-bottom:0">Échelle :</span>
    <button class="period-tab ${statsPeriod==='quarterly'?'active':''}" onclick="statsPeriod='quarterly';renderStats()">Par trimestre (an en cours)</button>
    <button class="period-tab ${statsPeriod==='5y'?'active':''}"        onclick="statsPeriod='5y';renderStats()">5 ans</button>
    <button class="period-tab ${statsPeriod==='10y'?'active':''}"       onclick="statsPeriod='10y';renderStats()">10 ans</button>`;
  scroll.appendChild(toolbar);

  scroll.appendChild(buildOccTable(pData, cons, isCurPeriod, consOcc, occClass));
  scroll.appendChild(buildFinTable(pData, wLabel, wPeriod, isCurPeriod));
  // Retirés le 2026-12-10 (« ne servent plus ») : graphiques « Évolution du Chiffre d'Affaires »
  // et « Évolution du TJM & Taux d'occupation », bloc « Prochaines échéances — 90 jours » (repris
  // par « À faire » et la phrase de l'Accueil).
  scroll.appendChild(buildClientTable(curPD, cons, wDays));

  scroll.scrollTop = prevScrollTop;
}

// ── Chart helpers ──────────────────────────────────────────────────────────────

// series: [{ label, color, values }] — values a un point par mois (12 = année civile complète).
// Une courbe par nature d'information. Clic sur un point = infobulle avec la valeur exacte du mois.
// Formes de repère (en plus de la couleur) pour distinguer les courbes sans dépendre
// uniquement de la teinte — utile en cas de daltonisme.
function drawMarker(NS, svg, shape, cx, cy, r, color, opacity) {
  const el = shape === 'square'   ? document.createElementNS(NS, 'rect')
           : shape === 'diamond'  ? document.createElementNS(NS, 'rect')
           : shape === 'triangle' ? document.createElementNS(NS, 'polygon')
           : shape === 'triangleDown' ? document.createElementNS(NS, 'polygon')
           : shape === 'cross'    ? document.createElementNS(NS, 'path')
           : document.createElementNS(NS, 'circle'); // 'circle' par défaut
  if (shape === 'square') {
    el.setAttribute('x', cx - r); el.setAttribute('y', cy - r);
    el.setAttribute('width', r*2); el.setAttribute('height', r*2);
  } else if (shape === 'diamond') {
    el.setAttribute('x', cx - r); el.setAttribute('y', cy - r);
    el.setAttribute('width', r*2); el.setAttribute('height', r*2);
    el.setAttribute('transform', `rotate(45 ${cx} ${cy})`);
  } else if (shape === 'triangle') {
    el.setAttribute('points', `${cx},${cy-r*1.15} ${cx-r*1.1},${cy+r*0.85} ${cx+r*1.1},${cy+r*0.85}`);
  } else if (shape === 'triangleDown') {
    el.setAttribute('points', `${cx},${cy+r*1.15} ${cx-r*1.1},${cy-r*0.85} ${cx+r*1.1},${cy-r*0.85}`);
  } else if (shape === 'cross') {
    const a = r*0.9;
    el.setAttribute('d', `M ${cx-a} ${cy-a} L ${cx+a} ${cy+a} M ${cx-a} ${cy+a} L ${cx+a} ${cy-a}`);
    el.setAttribute('stroke', color); el.setAttribute('stroke-width', '2'); el.setAttribute('stroke-linecap', 'round');
    if (opacity !== undefined) el.setAttribute('stroke-opacity', opacity);
    svg.appendChild(el);
    return el;
  } else {
    el.setAttribute('cx', cx); el.setAttribute('cy', cy); el.setAttribute('r', r);
  }
  el.setAttribute('fill', color);
  el.setAttribute('stroke', 'var(--surface)'); el.setAttribute('stroke-width', '1.3');
  if (opacity !== undefined) el.setAttribute('fill-opacity', opacity);
  svg.appendChild(el);
  return el;
}

// Etat des courbes masquées par l'utilisateur (persiste tant que la page reste ouverte),
// gardé en dehors de la fonction pour survivre aux re-rendus.
const hiddenChartSeries = new Set();

// opts (facultatif) rend le graphique utilisable hors de l'Accueil (suivi de prestation) :
// hidden = courbes masquées, onFocus(i) / onToggle() = re-rendu après un clic, fmt / fmtAxis =
// format des valeurs (euros par défaut). Sans opts : état et re-rendu de la page Accueil.
function buildMultiLineChart(months, series, focusIdx, yDomain, opts = {}) {
  const hidden   = opts.hidden || hiddenChartSeries;
  const onFocus  = opts.onFocus || (i => { chartFocusIdx = i; renderStats(); });
  const onToggle = opts.onToggle || renderStats;
  const container = document.createElement('div');
  const validSeries = series.filter(s => s.values.some(v => v !== null && v !== undefined));
  if (!validSeries.length) {
    container.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:var(--text-base)">Aucune donnée sur cette période</div>`;
    return container;
  }
  const shownSeries = validSeries.filter(s => !hidden.has(s.label));

  const W = 760, H = 240;
  const PAD = { top: 20, right: 14, bottom: 30, left: 64 };
  const cW = W - PAD.left - PAD.right;
  const cH = H - PAD.top  - PAD.bottom;
  const n  = months.length;

  const fmtEuro = opts.fmt || (v => Math.round(v).toLocaleString('fr-FR') + ' €');
  const fmtK = opts.fmtAxis || (v => { const a = Math.abs(v); return (v<0?'-':'') + (a >= 1000000 ? (a/1000000).toFixed(1)+'M' : a >= 1000 ? Math.round(a/1000)+'k' : Math.round(a)); });

  let yMax, yMin;
  if (yDomain) {
    ({ yMax, yMin } = yDomain);
  } else {
    const scaleSeries = shownSeries.length ? shownSeries : validSeries;
    const allVals = scaleSeries.flatMap(s => s.values.filter(v => v !== null && v !== undefined));
    yMax = Math.max(0, ...allVals) * 1.15 || 1;
    yMin = Math.min(0, Math.min(...allVals) * 1.15);
  }
  const range = (yMax - yMin) || 1;

  function xPx(i) { return PAD.left + (n > 1 ? i / (n - 1) : 0.5) * cW; }
  function yPx(v) { return PAD.top + cH * (1 - (v - yMin) / range); }
  const zeroY = yPx(0);

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.style.cssText = `width:100%;aspect-ratio:${W}/${H};display:block;overflow:visible`;

  const nT = 4;
  for (let t = 0; t <= nT; t++) {
    const v = yMin + range * t / nT;
    const y = yPx(v);
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', PAD.left); line.setAttribute('x2', W - PAD.right);
    line.setAttribute('y1', y.toFixed(1)); line.setAttribute('y2', y.toFixed(1));
    line.setAttribute('stroke', 'var(--border)'); line.setAttribute('stroke-width', '0.8');
    svg.appendChild(line);
    const label = document.createElementNS(NS, 'text');
    label.setAttribute('x', PAD.left - 6); label.setAttribute('y', y.toFixed(1));
    label.setAttribute('text-anchor', 'end'); label.setAttribute('dominant-baseline', 'middle');
    label.setAttribute('font-size', '9'); label.setAttribute('fill', 'var(--text-muted)');
    label.textContent = fmtK(v);
    svg.appendChild(label);
  }
  if (yMin < 0) {
    const zl = document.createElementNS(NS, 'line');
    zl.setAttribute('x1', PAD.left); zl.setAttribute('x2', W - PAD.right);
    zl.setAttribute('y1', zeroY.toFixed(1)); zl.setAttribute('y2', zeroY.toFixed(1));
    zl.setAttribute('stroke', 'var(--neutral)'); zl.setAttribute('stroke-width', '1');
    svg.appendChild(zl);
  }

  months.forEach((m, i) => {
    const x = xPx(i);
    const isFocus = i === focusIdx;
    const xLabel = document.createElementNS(NS, 'text');
    xLabel.setAttribute('x', x.toFixed(1));
    xLabel.setAttribute('y', H - 6);
    xLabel.setAttribute('text-anchor', 'middle');
    xLabel.setAttribute('font-size', '9');
    xLabel.setAttribute('font-weight', isFocus ? '700' : '400');
    xLabel.setAttribute('fill', isFocus ? 'var(--accent)' : 'var(--text-muted)');
    xLabel.textContent = m.short;
    xLabel.style.cursor = 'pointer';
    xLabel.addEventListener('click', () => onFocus(i));
    const titleEl = document.createElementNS(NS, 'title');
    titleEl.textContent = `Afficher les valeurs de ${m.label} dans la légende`;
    xLabel.appendChild(titleEl);
    svg.appendChild(xLabel);
  });

  shownSeries.forEach(s => {
    let d = '';
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) return;
      const x = xPx(i).toFixed(1), y = yPx(v).toFixed(1);
      d += (d === '' ? 'M ' : ' L ') + x + ' ' + y;
    });
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', s.color);
    path.setAttribute('stroke-width', s.reference ? '1.4' : '2.2');
    path.setAttribute('stroke-opacity', s.reference ? '0.45' : '1');
    path.setAttribute('stroke-linejoin', 'round');
    if (s.dash) path.setAttribute('stroke-dasharray', s.dash);
    svg.appendChild(path);

    s.values.forEach((v, i) => {
      if (v === null || v === undefined) return;
      const x = xPx(i).toFixed(1), y = yPx(v).toFixed(1);
      drawMarker(NS, svg, s.shape, +x, +y, s.reference ? 2.4 : 3.6, s.color, s.reference ? 0.45 : 1);
      // Zone de clic agrandie (accessibilité tactile), invisible, posée sur le repère
      const hit = document.createElementNS(NS, 'circle');
      hit.setAttribute('cx', x); hit.setAttribute('cy', y); hit.setAttribute('r', '9');
      hit.setAttribute('fill', 'transparent');
      hit.style.cursor = 'pointer';
      hit.addEventListener('click', (e) => {
        e.stopPropagation();
        showPointTooltip(hit, `<strong>${s.label} · ${months[i].label}</strong>${fmtEuro(v)}`);
      });
      svg.appendChild(hit);
    });
  });

  const axis = document.createElementNS(NS, 'line');
  axis.setAttribute('x1', PAD.left); axis.setAttribute('x2', PAD.left);
  axis.setAttribute('y1', PAD.top); axis.setAttribute('y2', H - PAD.bottom);
  axis.setAttribute('stroke', 'var(--border)'); axis.setAttribute('stroke-width', '1');
  svg.appendChild(axis);

  container.appendChild(svg);

  const focusNote = document.createElement('div');
  focusNote.style.cssText = 'font-size:var(--text-xs);color:var(--text-muted);margin-top:10px';
  focusNote.textContent = `Valeurs affichées ci-dessous au point : ${months[focusIdx]?.label ?? '—'} · cliquer un autre repère sur l'axe pour changer`;
  container.appendChild(focusNote);

  const legend = document.createElement('div');
  legend.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 10px;margin-top:8px;font-size:var(--text-sm)';
  validSeries.forEach(s => {
    const isHidden = hidden.has(s.label);
    const curVal   = s.values[focusIdx];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(!isHidden));
    btn.title = isHidden ? `Afficher la courbe ${s.label}` : `Masquer la courbe ${s.label}`;
    btn.style.cssText = `display:inline-flex;align-items:center;gap:6px;padding:4px 9px;
      border-radius:20px;border:1px solid var(--border);background:${isHidden ? 'transparent' : 'var(--surface2)'};
      color:var(--text-dim);cursor:pointer;font-size:var(--text-sm);opacity:${isHidden ? 0.45 : 1};transition:opacity .15s`;

    const swatchNS = 'http://www.w3.org/2000/svg';
    const swatch = document.createElementNS(swatchNS, 'svg');
    swatch.setAttribute('width', '18'); swatch.setAttribute('height', '12'); swatch.setAttribute('viewBox', '0 0 18 12');
    const swLine = document.createElementNS(swatchNS, 'line');
    swLine.setAttribute('x1', '0'); swLine.setAttribute('y1', '6'); swLine.setAttribute('x2', '18'); swLine.setAttribute('y2', '6');
    swLine.setAttribute('stroke', s.color); swLine.setAttribute('stroke-width', '2.2');
    if (s.dash) swLine.setAttribute('stroke-dasharray', s.dash);
    swatch.appendChild(swLine);
    drawMarker(swatchNS, swatch, s.shape, 9, 6, 3.2, s.color);
    btn.appendChild(swatch);

    const textSpan = document.createElement('span');
    textSpan.style.textDecoration = isHidden ? 'line-through' : 'none';
    textSpan.innerHTML = curVal !== null && curVal !== undefined
      ? `${s.label} : <strong style="color:${s.color}">${fmtEuro(curVal)}</strong>`
      : s.label;
    btn.appendChild(textSpan);

    btn.addEventListener('click', () => {
      if (isHidden) hidden.delete(s.label); else hidden.add(s.label);
      onToggle();
    });
    legend.appendChild(btn);
  });
  container.appendChild(legend);

  return container;
}

// ─── FILTER ───────────────────────────────────────────────────────────────────
// Vocabulaire commun de statut, partagé par Prestation/Opportunité/Candidature — un même
// bouton de filtre ("En attente", "Gagnées"...) doit regrouper le statut équivalent des 3
// entités, sinon les pastilles Opportunité/Candidature du tableau unifié (Vue liste) ne
// correspondent à aucun filtre affiché.
function statusBucket(kind, status) {
  if (kind === 'prestation')  return { en_cours: 'en_cours', en_pause: 'en_cours', terminee: 'gagne' }[status];
  if (kind === 'opportunite') return { ouvert: 'en_attente', pourvu: 'gagne', abandonne: 'perdu' }[status];
  if (kind === 'candidature') return { en_attente: 'en_attente', gagnee: 'gagne', perdue: 'perdu' }[status];
  return undefined;
}

// Combine le filtre de statut (commun) et le filtre de type (Prestations vs
// Opportunités/Candidatures) — utilisé pour les 3 natures de ligne, Gantt et Vue liste.
function matchStatusAndType(kind, status) {
  if (filterType === 'prestation' && kind !== 'prestation') return false;
  if (filterType === 'opportunite' && kind === 'prestation') return false;
  return filterStatus === 'all' || statusBucket(kind, status) === filterStatus;
}

function setFilter(s) {
  filterStatus = s;
  // .viewmode-btn et .type-filter-btn exclus : ce sont 2 autres groupes de boutons
  // indépendants (onglets Consultants/Clients, filtre Type) — sans cette exclusion, ce
  // querySelectorAll les désélectionne aussi (leur dataset.s est vide, ne matche jamais s).
  document.querySelectorAll('.filter-btn:not(.viewmode-btn):not(.type-filter-btn)').forEach(b => b.classList.toggle('active', b.dataset.s === s));
  render();
}

function setFilterType(t) {
  filterType = t;
  document.querySelectorAll('.type-filter-btn').forEach(b => b.classList.toggle('active', b.dataset.t === t));
  render();
}

// ─── STATS · NAVIGATION DU GRAPHIQUE CA & MARGE ────────────────────────────────
function setChartMode(m) {
  chartMode = m;
  chartFocusIdx = null; // les index ne sont plus comparables d'un mode à l'autre
  renderStats();
}

function navChartYear(delta) {
  chartYear += delta;
  chartFocusIdx = null;
  renderStats();
}

// ─── VIEW SWITCH ──────────────────────────────────────────────────────────────
function switchView(v) {
  currentView = v;
  document.querySelectorAll('.nav-item').forEach(n => {
    n.classList.toggle('active', n.dataset.view === v);
    // aria-current : la vue active est annoncée aux lecteurs d'écran, pas seulement soulignée (charte §15)
    if (n.dataset.view === v) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');
  });
  document.getElementById('gantt-container').style.display     = v==='gantt' ? 'flex' : 'none';
  document.getElementById('list-view-container').style.display = v==='list'  ? 'flex' : 'none';
  document.getElementById('stats-view').style.display           = v==='stats' ? 'flex' : 'none';
  render();
}

// ─── PRESTATION MODAL ────────────────────────────────────────────────────────
function openPrestModal(p, forceConsId) {
  modalWonCandidatureId = null;
  clearFieldErrors(['f-client', 'f-start', 'f-end', 'f-tjm', 'f-prix-forfait', 'f-cons', 'f-nature']);
  const overlay = document.getElementById('prest-overlay');
  overlay.classList.add('open');

  const sel = document.getElementById('f-cons');
  sel.innerHTML = '';
  S.consultants.forEach(c => {
    const o = document.createElement('option');
    o.value = c.id; o.textContent = c.name;
    sel.appendChild(o);
  });
  sel.disabled = currentProfile?.type === 'consultant';

  if (p) {
    document.getElementById('prest-modal-title').textContent = 'Modifier la prestation';
    document.getElementById('btn-del-prest').style.display = 'block';
    document.getElementById('f-id').value       = p.id;
    document.getElementById('f-cons').value     = p.consultantId;
    document.getElementById('f-nature').value   = p.nature || 'mission';
    document.getElementById('f-titre').value    = p.titre || '';
    document.getElementById('f-client').value   = p.client || '';
    document.getElementById('f-service').value  = p.clientService || '';
    document.getElementById('f-start').value    = p.startDate || '';
    document.getElementById('f-end').value      = p.endDate || '';
    document.getElementById('f-tjm').value      = p.tjm || '';
    document.getElementById('f-prix-forfait').value = p.prixForfait || '';
    document.getElementById('f-fte').value      = p.fte || 5;
    document.getElementById('f-uo').value       = p.limiteUOAn || '';
    document.getElementById('f-notes').value    = p.notes || '';
    modalMissionEvents = p.missionEvents ? p.missionEvents.map(e => ({...e})) : [];
    modalRevisions = p.tjmRevisions ? [...p.tjmRevisions] : [];
    document.getElementById('f-opportunite-id').value = p.opportuniteId || '';
  } else {
    document.getElementById('prest-modal-title').textContent = 'Ajouter une prestation';
    document.getElementById('btn-del-prest').style.display = 'none';
    document.getElementById('f-id').value       = '';
    document.getElementById('f-nature').value   = 'mission';
    document.getElementById('f-titre').value    = '';
    document.getElementById('f-client').value   = '';
    document.getElementById('f-service').value  = '';
    document.getElementById('f-start').value    = '';
    document.getElementById('f-end').value      = '';
    document.getElementById('f-tjm').value      = '';
    document.getElementById('f-prix-forfait').value = '';
    document.getElementById('f-fte').value      = '5';
    document.getElementById('f-uo').value       = '';
    document.getElementById('f-commercial').value = '';
    document.getElementById('f-notes').value    = '';
    modalMissionEvents = [];
    modalRevisions = [];
    document.getElementById('f-opportunite-id').value = '';
    if (forceConsId) sel.value = forceConsId;
    else if (filterCons) sel.value = filterCons;
    prefillTjmFromConsultant();
  }
  if (p) document.getElementById('f-commercial').value = p.commercialId || '';

  // p sans opportuniteId : rien à dire tant qu'on ne sait pas si l'utilisateur va en attacher une
  // (cas d'une prestation en cours de création qui n'est pas issue d'une candidature gagnée).
  // p existant (avec ou sans opportuniteId) : une prestation existante ne s'édite plus que via
  // "Suivre la demande" (openSuiviDemande()) — jamais en modale de création directe. Le bandeau
  // "Issue d'une opportunité" y serait redondant avec le bloc Opportunité affiché juste en
  // dessous, et "Créée directement, sans opportunité au préalable" est désormais affiché dans la
  // sous-info de la carte KPI "Profils engagés" (renderSuiviDemandeKpis()) — les deux cas sont
  // donc masqués ici. showOriginBannerLinked() reste utilisée ailleurs
  // (followMarkWon(), juste après avoir gagné une candidature), dans le flux de
  // création où l'Opportunité n'est pas visible.
  hideOriginBanner();

  document.getElementById('ev-type').value = 'prolongation';
  updateEvTypeUI();
  renderRevisions();
  renderMissionEvents();
  updateBadges();
  updateLockedSections();
  document.getElementById('mission-edit-section').style.display = 'none';
  document.getElementById('tarif-edit-section').style.display   = 'none';
  prestModalSnapshot = prestFormState();
  openModalA11y('prest-overlay');
}

// TJM initial/Taux d'occupation et Modification de la mission ne sont des champs de "définition"
// qu'à la création directe d'une prestation (pas issue d'une opportunité) : dès que la prestation
// existe déjà (édition) ou qu'elle vient d'une candidature gagnée, ils passent en lecture seule —
// tout changement passe alors par les tables de tarification/modification ci-dessous. Les 2
// paires de blocs sont mutuellement exclusives : champs de définition (création) d'un côté,
// table en lecture seule + bouton "Modifier" de l'autre — jamais les deux en même temps.
// Axe indépendant, ajouté ensuite : la nature choisie (mission/forfait/projet_interne) décide
// QUEL champ de prix afficher (TJM vs prix forfaitaire vs aucun), et si l'historique de
// révisions a un sens — seule une mission est révisable dans le temps ; un forfait a un prix
// fixé une fois pour toute la prestation, un projet interne n'a pas de prix du tout.
function updateLockedSections() {
  const nature    = document.getElementById('f-nature').value || 'mission';
  const isForfait = nature === 'forfait';
  const isInterne = nature === 'projet_interne';
  const existing  = !!document.getElementById('f-id').value;
  const fromOpp   = !!document.getElementById('f-opportunite-id').value;
  // La mission (prolongation/pause/sortie anticipée) s'applique quelle que soit la nature —
  // un forfait comme un projet interne peuvent aussi être prolongés ou arrêtés plus tôt.
  const missionLocked = existing || fromOpp;
  document.getElementById('mission-history-block').style.display = missionLocked ? '' : 'none';

  document.getElementById('tjm-field-wrap').style.display          = (isForfait || isInterne) ? 'none' : '';
  document.getElementById('prix-forfait-field-wrap').style.display = isForfait ? '' : 'none';

  if (isForfait || isInterne) {
    document.getElementById('tjm-fte-row').style.display         = '';
    document.getElementById('tarif-history-block').style.display = 'none';
    document.getElementById('f-tjm').disabled          = true;
    document.getElementById('f-prix-forfait').disabled = isInterne;
    return;
  }

  // Cas particulier : une prestation issue d'une candidature gagnée n'a pas forcément hérité
  // d'un TJM (champ optionnel côté Opportunité). Verrouiller quand même le TJM/Taux d'occupation
  // rendrait ce champ obligatoire invisible, donc impossible à corriger (bug constaté en test).
  // Le verrouillage tarification ne s'applique donc que s'il y a effectivement une valeur reprise.
  const hasBaseTjm  = !!document.getElementById('f-tjm').value;
  const tarifLocked = existing || (fromOpp && hasBaseTjm);

  document.getElementById('f-tjm').disabled = tarifLocked;
  document.getElementById('f-fte').disabled = tarifLocked;
  document.getElementById('tjm-fte-row').style.display          = tarifLocked ? 'none' : '';
  document.getElementById('tarif-history-block').style.display   = tarifLocked ? '' : 'none';
}

// Capture l'état courant du formulaire Prestation (champs + révisions + modifications de
// mission), pour détecter une saisie non enregistrée avant de fermer la modale sans confirmation.
function prestFormState() {
  const data = {};
  document.querySelectorAll('#prest-modal-box input, #prest-modal-box select, #prest-modal-box textarea')
    .forEach(el => { if (el.id) data[el.id] = el.value; });
  data._revisions     = modalRevisions;
  data._missionEvents = modalMissionEvents;
  return JSON.stringify(data);
}

function cancelPrestModal() {
  if (prestFormState() !== prestModalSnapshot) {
    if (!confirm('Des modifications non enregistrées seront perdues. Annuler quand même ?')) return;
  }
  closeModal('prest-overlay');
  returnToSuiviDemande();
}

// Modification de la mission et Révisions TJM sont des modifications d'une prestation déjà
// créée, pas des attributs de base : masquées par défaut derrière un bouton "Modifier", pour que
// la fiche affiche d'abord un état lisible plutôt que tous les formulaires d'édition à la fois.
function toggleMissionEdit() {
  const el = document.getElementById('mission-edit-section');
  el.style.display = el.style.display === 'none' ? '' : 'none';
}
function toggleTarifEdit() {
  const el = document.getElementById('tarif-edit-section');
  el.style.display = el.style.display === 'none' ? '' : 'none';
}

// N'affiche "Date de reprise" que pour une Pause (seul type concerné par une reprise).
function updateEvTypeUI() {
  document.getElementById('ev-resume-wrap').style.display =
    document.getElementById('ev-type').value === 'pause' ? '' : 'none';
}

const MISSION_EVENT_LABELS = { prolongation: 'Prolongation', pause: 'Pause', sortie_anticipee: 'Sortie anticipée' };

function addMissionEvent() {
  const type       = document.getElementById('ev-type').value;
  const date       = document.getElementById('ev-date').value;
  const resumeDate = document.getElementById('ev-resume').value;
  if (!date) { showToast('Saisissez une date d\'effet', 'error'); return; }
  if (type === 'pause' && resumeDate && resumeDate <= date) {
    showToast('La date de reprise doit être après la date d\'effet', 'error'); return;
  }
  modalMissionEvents.push({
    id: genId(), type, date,
    // Pause saisie dans la fiche d'un consultant = pause de ce consultant seulement (décision
    // 2026-12-10) ; les pauses communes à la prestation se gèrent dans les Réglages.
    ...(type === 'pause' ? { scope: 'consultant' } : {}),
    ...(type === 'pause' && resumeDate ? { resumeDate } : {}),
  });
  modalMissionEvents.sort((a,b) => a.date.localeCompare(b.date));
  document.getElementById('ev-date').value   = '';
  document.getElementById('ev-resume').value = '';
  renderMissionEvents();
  updateBadges();
}

function removeMissionEvent(id) {
  if (!confirm('Supprimer cette modification ?')) return;
  modalMissionEvents = modalMissionEvents.filter(e => e.id !== id);
  renderMissionEvents();
  updateBadges();
}

function renderMissionEvents() {
  const tbody = document.getElementById('mission-table-body');
  tbody.innerHTML = '';
  if (!modalMissionEvents.length) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:var(--text-muted);padding:6px 0;white-space:normal">Aucune modification — la mission suit ses dates initiales.</td></tr>`;
    return;
  }
  modalMissionEvents.forEach(e => {
    // Une pause COMMUNE est un réglage d'entité (voir "Réglages de la prestation") : affichée ici
    // pour le contexte, pas supprimable depuis la fiche individuelle. Une pause individuelle
    // (scope: 'consultant') appartient à ce consultant : supprimable ici.
    const delBtn = e.type === 'pause' && e.scope !== 'consultant' ? '' :
      `<button class="btn-icon" onclick="removeMissionEvent('${e.id}')" title="Supprimer" aria-label="Supprimer cette modification" style="width:22px;height:22px;font-size:var(--text-sm)">×</button>`;
    tbody.innerHTML += `
      <tr>
        <td>${MISSION_EVENT_LABELS[e.type] || e.type}</td>
        <td>${fmtD(e.date)}</td>
        <td>${e.resumeDate ? fmtD(e.resumeDate) : '—'}</td>
        <td>${delBtn}</td>
      </tr>`;
  });
}

function updateTcDisplay() {
  const cc = parseFloat(document.getElementById('cf-cout-complet').value) || 0;
  const disp = document.getElementById('cf-tc-display');
  const current = modalCostRevisions.length ? modalCostRevisions[modalCostRevisions.length-1].coutComplet : cc;
  if (current > 0) {
    const tc = Math.round(current * 1.32);
    const diff = current - cc;
    disp.innerHTML = `TC : <strong style="color:var(--purple)">${tc.toLocaleString('fr-FR')} €/j</strong><div style="font-size:var(--text-xs);color:var(--text-muted);margin-top:2px">Marge 32% incluse</div>`
      + (modalCostRevisions.length ? `<div style="font-size:var(--text-sm);margin-top:4px">Coût complet actuel : <strong style="color:var(--orange)">${current.toLocaleString('fr-FR')} €/j</strong> <span style="color:${diff>=0?'var(--green)':'var(--red)'}">(${diff>=0?'+':''}${diff} €)</span></div>` : '');
  } else {
    disp.textContent = '';
  }
}

function addCostRevision() {
  const date  = document.getElementById('cost-rev-date').value;
  const value = parseFloat(document.getElementById('cost-rev-value').value);
  if (!date)  { showToast('Saisissez une date de mise en place', 'error'); return; }
  if (!value) { showToast('Saisissez un coût complet', 'error'); return; }
  modalCostRevisions = modalCostRevisions.filter(r => r.date !== date);
  modalCostRevisions.push({ date, coutComplet: value });
  modalCostRevisions.sort((a,b) => a.date.localeCompare(b.date));
  document.getElementById('cost-rev-date').value  = '';
  document.getElementById('cost-rev-value').value = '';
  renderCostRevisions();
  updateTcDisplay();
}

function removeCostRevision(date) {
  if (!confirm('Supprimer cette révision du coût complet ?')) return;
  modalCostRevisions = modalCostRevisions.filter(r => r.date !== date);
  renderCostRevisions();
  updateTcDisplay();
}

function renderCostRevisions() {
  const el = document.getElementById('cost-revision-list');
  el.innerHTML = '';
  const baseCc = parseFloat(document.getElementById('cf-cout-complet').value) || 0;
  if (!modalCostRevisions.length) {
    el.innerHTML = `<div style="font-size:var(--text-sm);color:var(--text-muted);padding:6px 0 10px">Aucune révision — le coût complet de base s'applique.</div>`;
    return;
  }
  modalCostRevisions.forEach((r, i) => {
    const prev = i === 0 ? baseCc : modalCostRevisions[i-1].coutComplet;
    const diff = r.coutComplet - prev;
    el.innerHTML += `
      <div class="revision-item">
        <span class="revision-date">${fmtD(r.date)}</span>
        <span class="revision-tjm">${r.coutComplet.toLocaleString('fr-FR')} €/j</span>
        ${prev ? `<span class="revision-delta ${diff>=0?'delta-up':'delta-down'}">${diff>=0?'+':''}${diff} €</span>` : ''}
        <button class="btn-icon" onclick="removeCostRevision('${r.date}')" title="Supprimer" aria-label="Supprimer cette révision de coût" style="width:22px;height:22px;font-size:var(--text-sm)">×</button>
      </div>`;
  });
}

function updateBadges() {
  // Même logique que prestationStatus()/effectiveEnd()/activePause(), mais sur l'état du
  // formulaire (modalMissionEvents, pas encore une vraie Prestation) — pour afficher le statut
  // calculé en direct pendant la saisie.
  const endDate  = document.getElementById('f-end').value;
  const endEvts  = modalMissionEvents.filter(e => e.type === 'prolongation' || e.type === 'sortie_anticipee');
  const effEnd   = endEvts.length ? endEvts[endEvts.length - 1].date : endDate;
  const today    = todayStr();
  const pauseNow = modalMissionEvents.find(e => e.type === 'pause' && e.date <= today && (!e.resumeDate || e.resumeDate > today));

  const statusEl = document.getElementById('f-status-display');
  if (pauseNow) {
    statusEl.textContent = 'En pause';
    statusEl.className = 'status-pill pill-en_pause';
  } else if (effEnd) {
    const terminee = effEnd < today;
    statusEl.textContent = terminee ? 'Terminée' : 'En cours';
    statusEl.className = `status-pill ${terminee ? 'pill-terminee' : 'pill-en_cours'}`;
  } else {
    statusEl.textContent = '';
    statusEl.className = 'status-pill';
  }

  // Le résumé (dates, TJM actuel, taux d'occupation, marge, dernière modification) ne s'affiche
  // que pour une prestation verrouillée (existe déjà, ou vient d'une opportunité) : à la création
  // directe, rien à résumer par définition — on ne sait pas encore ce qui sera fait de la mission.
  const locked = !!document.getElementById('f-id').value || !!document.getElementById('f-opportunite-id').value;

  const startDate = document.getElementById('f-start').value;
  document.getElementById('mission-dates-display').textContent =
    locked && startDate && effEnd ? `${fmtD(startDate)} → ${fmtD(effEnd)}` : '';

  const baseTjm = parseFloat(document.getElementById('f-tjm').value) || null;
  const baseFte = parseInt(document.getElementById('f-fte').value)   || null;
  const tjmRevs = modalRevisions.filter(r => r.tjm !== undefined);
  const fteRevs = modalRevisions.filter(r => r.fte !== undefined);
  // TJM/taux d'occupation "en cours" : dernière révision connue, sinon la valeur de départ — même
  // valeur que la 1re/dernière ligne de la table de tarification (renderRevisions()).
  const curTjm = tjmRevs.length ? tjmRevs[tjmRevs.length - 1].tjm : baseTjm;
  const curFte = fteRevs.length ? fteRevs[fteRevs.length - 1].fte : baseFte;

  // Taux de marge hebdo = (TJM − coût complet du consultant) / TJM, sur le TJM en cours (pas la
  // valeur de départ). Le taux d'occupation (jours/semaine) n'entre pas dans le calcul : il
  // multiplie recette ET coût de la même façon, un TAUX (contrairement à un montant) reste donc
  // le même quel que soit le temps de présence.
  const margeEl = document.getElementById('marge-hebdo-display');
  const consultant = S.consultants.find(c => c.id === document.getElementById('f-cons').value);
  const cout = consultant ? currentCoutComplet(consultant, todayStr()) : 0;
  if (locked && curTjm && cout > 0) {
    const margePct = Math.round((curTjm - cout) / curTjm * 100);
    const color = margePct >= 20 ? 'var(--green)' : margePct >= 10 ? 'var(--yellow)' : 'var(--red)';
    margeEl.innerHTML = `Taux de marge hebdo : <strong style="color:${color}">${margePct}%</strong>`;
  } else {
    margeEl.textContent = '';
  }

  const tjmDisp = document.getElementById('current-tjm-display');
  if (locked && curTjm) {
    const diff = tjmRevs.length && baseTjm ? curTjm - baseTjm : null;
    tjmDisp.innerHTML = `TJM actuel : <strong style="color:var(--accent)">${curTjm.toLocaleString('fr-FR')} €/j</strong>` +
      (diff !== null ? ` <span style="color:${diff>=0?'var(--green)':'var(--red)'};">(${diff>=0?'+':''}${diff} €)</span>` : '');
  } else {
    tjmDisp.textContent = '';
  }

  document.getElementById('current-fte-display').textContent =
    locked && curFte ? `Taux d'occupation actuel : ${curFte}/5` : '';

  // Dernière modification de mission enregistrée (n'importe quel type), s'il y en a une —
  // uniquement la plus récente par date d'effet, pas tout l'historique (déjà dans la table
  // "Modification de la mission" plus bas).
  const lastEvtDisp = document.getElementById('last-mission-event-display');
  if (locked && modalMissionEvents.length) {
    const last = modalMissionEvents[modalMissionEvents.length - 1];
    const label = MISSION_EVENT_LABELS[last.type] || last.type;
    lastEvtDisp.textContent = `Dernière modification : ${label} · ${fmtD(last.date)}${last.resumeDate ? ` → reprise ${fmtD(last.resumeDate)}` : ''}`;
  } else {
    lastEvtDisp.textContent = '';
  }

  refreshSuiviDemandeIfOpen();
}

// Une révision porte un TJM et/ou un taux d'occupation (au moins un des deux) + une date. Si une
// entrée existe déjà à cette date, on la complète plutôt que de l'écraser (ex: TJM ajouté un
// jour, taux d'occupation ajouté le même jour plus tard — les deux doivent survivre ensemble).
function addRevision() {
  const date   = document.getElementById('rev-date').value;
  const tjmVal = document.getElementById('rev-tjm').value;
  const fteVal = document.getElementById('rev-fte').value;
  const tjm = tjmVal ? parseFloat(tjmVal) : undefined;
  const fte = fteVal ? parseInt(fteVal)   : undefined;
  if (!date) { showToast('Saisissez une date de mise en place', 'error'); return; }
  if (tjm === undefined && fte === undefined) { showToast('Saisissez un TJM ou un taux d\'occupation', 'error'); return; }
  const existing = modalRevisions.find(r => r.date === date);
  if (existing) {
    if (tjm !== undefined) existing.tjm = tjm;
    if (fte !== undefined) existing.fte = fte;
  } else {
    modalRevisions.push({ date, ...(tjm !== undefined ? {tjm} : {}), ...(fte !== undefined ? {fte} : {}) });
    modalRevisions.sort((a,b) => a.date.localeCompare(b.date));
  }
  document.getElementById('rev-date').value = '';
  document.getElementById('rev-tjm').value  = '';
  document.getElementById('rev-fte').value  = '';
  renderRevisions();
  updateBadges();
}

function removeRevision(date) {
  if (!confirm('Supprimer cette révision ?')) return;
  modalRevisions = modalRevisions.filter(r => r.date !== date);
  renderRevisions();
  updateBadges();
}

// Table tarification = un instantané complet par ligne (valeurs de départ + chaque révision),
// pas seulement ce qui a changé ce jour-là : une ligne "taux d'occupation seul" reprend quand même
// le dernier TJM connu, pour que chaque colonne soit toujours lisible. Couleurs alignées sur les
// tags du haut de modale (TJM en accent, marge au même code vert/jaune/rouge).
function renderRevisions() {
  const tbody = document.getElementById('tarif-table-body');
  tbody.innerHTML = '';
  const baseTjm    = parseFloat(document.getElementById('f-tjm').value) || undefined;
  const baseFte    = parseInt(document.getElementById('f-fte').value)   || undefined;
  const startDate  = document.getElementById('f-start').value;
  const consultant = S.consultants.find(c => c.id === document.getElementById('f-cons').value);

  if (!startDate) {
    tbody.innerHTML = `<tr><td colspan="6" style="color:var(--text-muted);padding:6px 0;white-space:normal">Renseignez une date de début pour voir la tarification.</td></tr>`;
    return;
  }

  const rows = [{ date: startDate, tjm: baseTjm, fte: baseFte, base: true }, ...modalRevisions];
  let curTjm, curFte, prevTjm;
  rows.forEach(r => {
    if (r.tjm !== undefined) curTjm = r.tjm;
    if (r.fte !== undefined) curFte = r.fte;

    const cout = consultant ? currentCoutComplet(consultant, r.date) : 0;
    let margeHtml = '—';
    if (curTjm && cout > 0) {
      const pct = Math.round((curTjm - cout) / curTjm * 100);
      const color = pct >= 20 ? 'var(--green)' : pct >= 10 ? 'var(--yellow)' : 'var(--red)';
      margeHtml = `<span style="color:${color}">${pct}%</span>`;
    }

    let trendHtml = '<span style="color:var(--text-muted)">≈</span>';
    if (prevTjm !== undefined && curTjm !== undefined) {
      if (curTjm > prevTjm) trendHtml = '<span style="color:var(--green)">↑</span>';
      else if (curTjm < prevTjm) trendHtml = '<span style="color:var(--red)">↓</span>';
    }

    tbody.innerHTML += `
      <tr>
        <td><strong style="color:var(--accent)">${curTjm !== undefined ? curTjm.toLocaleString('fr-FR')+' €/j' : '—'}</strong></td>
        <td>${curFte !== undefined ? curFte+'/5' : '—'}</td>
        <td>${r.base ? 'Mise en place · ' : ''}${fmtD(r.date)}</td>
        <td>${margeHtml}</td>
        <td>${trendHtml}</td>
        <td>${r.base ? '' : `<button class="btn-icon" onclick="removeRevision('${r.date}')" title="Supprimer" aria-label="Supprimer cette révision" style="width:22px;height:22px;font-size:var(--text-sm)">×</button>`}</td>
      </tr>`;
    prevTjm = curTjm;
  });
}

// Écrit l'état courant du formulaire (+ révisions, événements de mission) dans S, sans fermer
// la modale. Retourne l'id de la prestation, ou null si la validation échoue. Symétrique à
// commitOpportuniteFromForm().
function commitPrestationFromForm() {
  const id           = document.getElementById('f-id').value;
  const consultantId = document.getElementById('f-cons').value;
  const client       = document.getElementById('f-client').value.trim();
  const clientService= document.getElementById('f-service').value.trim();
  const startDate    = document.getElementById('f-start').value;
  const endDate      = document.getElementById('f-end').value;
  const tjm          = parseFloat(document.getElementById('f-tjm').value) || 0;
  const prixForfait  = parseFloat(document.getElementById('f-prix-forfait').value) || 0;
  const fte          = parseInt(document.getElementById('f-fte').value) || 5;
  const limiteUOAn   = parseInt(document.getElementById('f-uo').value) || undefined;
  const nature       = document.getElementById('f-nature').value;
  const titre        = document.getElementById('f-titre').value.trim();
  const notes        = document.getElementById('f-notes').value.trim();
  const commercialId = document.getElementById('f-commercial').value || undefined;

  clearFieldErrors(['f-client', 'f-start', 'f-end', 'f-tjm', 'f-prix-forfait', 'f-cons', 'f-nature']);
  const missing = [];
  if (!client) missing.push('f-client');
  if (!startDate) missing.push('f-start');
  if (!endDate) missing.push('f-end');
  // Le prix dépend de la nature : TJM pour une mission, prix forfaitaire pour un forfait,
  // aucun des deux pour un projet interne (pas de prix).
  if (nature === 'mission' && !tjm) missing.push('f-tjm');
  if (nature === 'forfait' && !prixForfait) missing.push('f-prix-forfait');
  if (!consultantId) missing.push('f-cons');
  // Optionnelle à l'étape Opportunité (pas toujours connue dès la détection), mais devient
  // obligatoire ici si elle n'a pas déjà été reprise de l'opportunité d'origine.
  if (!nature) missing.push('f-nature');
  if (missing.length) {
    missing.forEach(id => markFieldInvalid(id, 'Ce champ est obligatoire.'));
    showToast('Merci de compléter les champs obligatoires en surbrillance', 'error');
    document.getElementById(missing[0]).focus();
    return null;
  }
  if (endDate < startDate) { markFieldInvalid('f-end', 'La date de fin doit être après la date de début.'); showToast('La date de fin doit être après la date de début', 'error'); document.getElementById('f-end').focus(); return null; }

  const opportuniteId = document.getElementById('f-opportunite-id').value || undefined;

  const prest = {
    id: id || genId(),
    consultantId, client, clientService, startDate, endDate,
    missionEvents: modalMissionEvents,
    tjm, fte, limiteUOAn, nature, titre, tjmRevisions: modalRevisions,
    prixForfait: nature === 'forfait' ? prixForfait : undefined,
    notes, opportuniteId, commercialId,
  };

  if (id) {
    const i = S.prestations.findIndex(p => p.id === id);
    if (i >= 0) S.prestations[i] = prest;
  } else {
    S.prestations.push(prest);
  }

  if (modalWonCandidatureId) {
    const cand = S.candidatures.find(c => c.id === modalWonCandidatureId);
    if (cand) {
      cand.status = 'gagnee';
      cand.prestationId = prest.id;
      recomputeOpportuniteStatus(cand.opportuniteId);
    }
    modalWonCandidatureId = null;
  }

  save();
  return prest.id;
}

function savePrestation() {
  const id = commitPrestationFromForm();
  if (id === null) return false;
  closeModal('prest-overlay');
  render();
  returnToSuiviDemande();
  showToast('Prestation enregistrée', 'success');
  return true;
}

function showOriginBannerLinked() {
  const b = document.getElementById('prest-origin-banner');
  b.className = 'modal-info-banner';
  b.style.display = '';
  b.innerHTML = `<span>Issue d'une opportunité</span>`;
}
function hideOriginBanner() {
  document.getElementById('prest-origin-banner').style.display = 'none';
}

// Recalcule le statut d'une opportunité à partir de la composition réelle de ses candidatures
// (règle documentée dans BACKLOG.md : granularité simplifiée à 3 valeurs) — partagé entre
// commitOpportuniteFromForm() et toute mutation directe de S.candidatures (ex: deletePrestation()
// qui détache une candidature gagnée). Sans aucune candidature, ne touche pas au statut : c'est
// alors le champ Statut du formulaire qui fait foi.
function recomputeOpportuniteStatus(oppId) {
  const opp = S.opportunites.find(o => o.id === oppId);
  if (!opp) return;
  const cands = S.candidatures.filter(c => c.opportuniteId === oppId);
  if (!cands.length) return;
  if (cands.some(c => c.status === 'gagnee')) opp.status = 'pourvu';
  else if (cands.every(c => c.status === 'perdue')) opp.status = 'abandonne';
  else opp.status = 'ouvert';
}

function deletePrestation() {
  const id = document.getElementById('f-id').value;
  if (!id) return;
  // Une prestation supprimée peut être celle d'une candidature gagnée : sans ce détachement,
  // la candidature restait "gagnée" avec un prestationId pointant vers une prestation qui
  // n'existe plus (bug latent constaté en explorant ce code).
  const linkedCand = S.candidatures.find(c => c.prestationId === id);
  const msg = 'Supprimer définitivement cette prestation ? Cette action est irréversible et ne peut pas être annulée.'
    + (linkedCand ? ' La candidature gagnée associée à cette mission repassera "en attente".' : '');
  if (!confirm(msg)) return;
  if (linkedCand) {
    linkedCand.status = 'en_attente';
    delete linkedCand.prestationId;
    recomputeOpportuniteStatus(linkedCand.opportuniteId);
  }
  S.prestations = S.prestations.filter(p => p.id !== id);
  save();
  closeSuiviDemande();
  render();
  returnToSuiviDemande();
  showToast('Prestation supprimée');
}

// ─── CONSULTANT MODAL ────────────────────────────────────────────────────────
function openConsModal(id) {
  clearFieldErrors(['cf-name', 'cf-date-entree', 'cf-date-sortie']);
  document.getElementById('cons-overlay').classList.add('open');
  if (id) {
    const c = S.consultants.find(x=>x.id===id);
    document.getElementById('cons-modal-title').textContent = 'Modifier le consultant';
    document.getElementById('btn-del-cons').style.display = 'block';
    document.getElementById('cf-id').value    = c.id;
    document.getElementById('cf-name').value  = c.name;
    document.getElementById('cf-role').value  = c.role||'';
    document.getElementById('cf-email').value = c.email||'';
    document.getElementById('cf-date-entree').value = c.dateEntree||'';
    document.getElementById('cf-date-sortie').value = c.dateSortie||'';
    document.getElementById('cf-cout-complet').value = c.coutComplet || '';
    modalCostRevisions = c.coutCompletRevisions ? [...c.coutCompletRevisions] : [];
    modalAbsences = c.absences ? c.absences.map(a => ({...a})) : [];
  } else {
    document.getElementById('cons-modal-title').textContent = 'Nouveau consultant';
    document.getElementById('btn-del-cons').style.display = 'none';
    document.getElementById('cf-id').value = document.getElementById('cf-name').value =
      document.getElementById('cf-role').value = document.getElementById('cf-email').value = '';
    document.getElementById('cf-date-entree').value = document.getElementById('cf-date-sortie').value = '';
    document.getElementById('cf-cout-complet').value = '';
    modalCostRevisions = [];
    modalAbsences = [];
  }
  document.getElementById('abs-period').value = '';
  document.getElementById('abs-start').value  = '';
  document.getElementById('abs-end').value    = '';
  updateAbsPeriodUI();
  renderCostRevisions();
  renderAbsences();
  updateTcDisplay();
  openModalA11y('cons-overlay');
}

// Une demi-journée n'a de sens que pour une seule date : le champ "Au" est masqué dans ce cas
// (la date de fin est forcée égale à la date de début dans addAbsence()).
function updateAbsPeriodUI() {
  document.getElementById('abs-end-wrap').style.display =
    document.getElementById('abs-period').value ? 'none' : '';
}

function addAbsence() {
  const period = document.getElementById('abs-period').value; // '' | 'matin' | 'apres-midi'
  const start  = document.getElementById('abs-start').value;
  const endRaw = document.getElementById('abs-end').value;
  if (!start) { showToast('Saisissez une date', 'error'); return; }
  const end = period ? start : (endRaw || start);
  if (end < start) { showToast('La date de fin doit être après la date de début', 'error'); return; }
  modalAbsences = modalAbsences.filter(a =>
    !(a.startDate === start && a.endDate === end && (a.period||'') === period));
  modalAbsences.push({ startDate: start, endDate: end, ...(period ? { period } : {}) });
  modalAbsences.sort((a,b) => a.startDate.localeCompare(b.startDate));
  document.getElementById('abs-period').value = '';
  document.getElementById('abs-start').value  = '';
  document.getElementById('abs-end').value    = '';
  updateAbsPeriodUI();
  renderAbsences();
}

function removeAbsence(startDate, endDate, period) {
  if (!confirm('Supprimer cette absence ?')) return;
  modalAbsences = modalAbsences.filter(a =>
    !(a.startDate === startDate && a.endDate === endDate && (a.period||'') === period));
  renderAbsences();
}

const ABSENCE_PERIOD_LABELS = { matin: 'Matin', 'apres-midi': 'Après-midi' };
function renderAbsences() {
  const el = document.getElementById('absence-list');
  el.innerHTML = '';
  if (!modalAbsences.length) {
    el.innerHTML = `<div style="font-size:var(--text-sm);color:var(--text-muted);padding:6px 0 10px">Aucune absence saisie.</div>`;
    return;
  }
  modalAbsences.forEach(a => {
    const label = a.period
      ? `${fmtD(a.startDate)} · ${ABSENCE_PERIOD_LABELS[a.period]}`
      : (a.startDate === a.endDate ? fmtD(a.startDate) : `${fmtD(a.startDate)} → ${fmtD(a.endDate)}`);
    el.innerHTML += `
      <div class="revision-item">
        <span class="revision-date">${label}</span>
        <button class="btn-icon" onclick="removeAbsence('${a.startDate}','${a.endDate}','${a.period||''}')" title="Supprimer" aria-label="Supprimer cette absence" style="width:22px;height:22px;font-size:var(--text-sm)">×</button>
      </div>`;
  });
}

function saveConsultant() {
  const id          = document.getElementById('cf-id').value;
  const name        = document.getElementById('cf-name').value.trim();
  const role        = document.getElementById('cf-role').value.trim();
  const email       = document.getElementById('cf-email').value.trim();
  const dateEntree  = document.getElementById('cf-date-entree').value;
  const dateSortie  = document.getElementById('cf-date-sortie').value;
  const coutComplet = parseFloat(document.getElementById('cf-cout-complet').value) || 0;
  clearFieldErrors(['cf-name', 'cf-date-entree', 'cf-date-sortie']);
  const missing = [];
  if (!name) missing.push('cf-name');
  if (!dateEntree) missing.push('cf-date-entree');
  if (missing.length) {
    missing.forEach(markFieldInvalid);
    showToast('Merci de compléter les champs obligatoires en surbrillance', 'error');
    document.getElementById(missing[0]).focus();
    return;
  }
  if (dateSortie && dateSortie < dateEntree) { markFieldInvalid('cf-date-sortie'); showToast('La date de sortie doit être après la date d\'entrée', 'error'); document.getElementById('cf-date-sortie').focus(); return; }
  if (id) {
    const i = S.consultants.findIndex(c=>c.id===id);
    if (i>=0) S.consultants[i] = {...S.consultants[i], name, role, email, dateEntree, dateSortie: dateSortie || undefined, coutComplet: coutComplet || undefined, coutCompletRevisions: modalCostRevisions.length ? modalCostRevisions : undefined, absences: modalAbsences.length ? modalAbsences : undefined};
  } else {
    S.consultants.push({ id: genId(), name, role, email, dateEntree, ...(dateSortie ? {dateSortie} : {}), ...(coutComplet ? {coutComplet} : {}), ...(modalCostRevisions.length ? {coutCompletRevisions: modalCostRevisions} : {}), ...(modalAbsences.length ? {absences: modalAbsences} : {}) });
  }
  save(); closeModal('cons-overlay'); render();
  showToast('Consultant enregistré', 'success');
}

function deleteConsultant() {
  const id = document.getElementById('cf-id').value;
  if (!id) return;
  const nb = S.prestations.filter(p=>p.consultantId===id).length;
  const msg = nb > 0
    ? `Ce consultant a ${nb} prestation(s) associée(s). Supprimer quand même ?`
    : 'Supprimer ce consultant ?';
  if (!confirm(msg)) return;
  S.consultants = S.consultants.filter(c=>c.id!==id);
  if (filterCons === id) filterCons = null;
  save(); closeModal('cons-overlay'); render();
  showToast('Consultant supprimé');
}

// ─── OPPORTUNITÉ MODAL ───────────────────────────────────────────────────────
// Une seule fenêtre trace tout le cycle de vie : besoin détecté → candidatures (pushs de
// book + soutenances par consultant candidat) → gagnée (bascule vers une prestation réelle,
// gérée par la modale Prestation existante) ou perdue/abandonnée.
function openOpportuniteModal(opp, prefillClient) {
  clearFieldErrors(['of-client', 'of-start', 'of-end', 'of-received']);
  document.getElementById('opportunite-overlay').classList.add('open');
  const createdLine = document.getElementById('of-created-line');
  if (opp) {
    document.getElementById('opportunite-modal-title').textContent = 'Modifier l\'opportunité';
    document.getElementById('btn-del-opp').style.display = 'block';
    document.getElementById('of-id').value      = opp.id;
    document.getElementById('of-client').value  = opp.client || '';
    document.getElementById('of-service').value = opp.clientService || '';
    document.getElementById('of-titre').value   = opp.titre || '';
    document.getElementById('of-start').value   = opp.startDate || '';
    document.getElementById('of-end').value     = opp.endDate || '';
    document.getElementById('of-nature').value  = opp.nature || '';
    document.getElementById('of-tjm').value     = opp.tjm || '';
    document.getElementById('of-fte').value     = opp.fte || '';
    document.getElementById('of-uo').value      = opp.limiteUOAn || '';
    document.getElementById('of-received').value = opp.receivedAt || '';
    createdLine.hidden = !opp.createdAt;
    createdLine.textContent = opp.createdAt ? `Créée le ${fmtD(opp.createdAt)}` : '';
  } else {
    document.getElementById('opportunite-modal-title').textContent = 'Ajouter une opportunité';
    document.getElementById('btn-del-opp').style.display = 'none';
    document.getElementById('of-id').value      = '';
    document.getElementById('of-client').value  = prefillClient || '';
    document.getElementById('of-service').value = '';
    document.getElementById('of-titre').value   = '';
    document.getElementById('of-start').value   = '';
    document.getElementById('of-end').value     = '';
    document.getElementById('of-nature').value  = '';
    document.getElementById('of-tjm').value     = '';
    document.getElementById('of-fte').value     = '';
    document.getElementById('of-uo').value      = '';
    document.getElementById('of-received').value = '';
    createdLine.hidden = true; // rien à afficher tant qu'elle n'a jamais été enregistrée
  }
  // Création : on enchaîne sur le suivi pour positionner un candidat (saveOpportunite())
  document.getElementById('btn-save-opp').textContent = opp ? 'Enregistrer' : 'Enregistrer et suivre';
  populateCommercialSelect('of-commercial', opp ? opp.commercialId : '');
  if (!opp) autoSuggestCommercial('of-client', 'of-commercial');
  oppModalSnapshot = oppFormState();
  openModalA11y('opportunite-overlay');
}

// Capture l'état courant du formulaire Opportunité, pour détecter une saisie non enregistrée
// avant de fermer la modale sans confirmation (cancelOpportuniteModal()).
function oppFormState() {
  const data = {};
  document.querySelectorAll('#opportunite-modal-box input, #opportunite-modal-box select, #opportunite-modal-box textarea')
    .forEach(el => { if (el.id) data[el.id] = el.value; });
  return JSON.stringify(data);
}

function cancelOpportuniteModal() {
  if (oppFormState() !== oppModalSnapshot) {
    if (!confirm('Des modifications non enregistrées seront perdues. Annuler quand même ?')) return;
  }
  closeModal('opportunite-overlay');
  // Venait de « Modifier le besoin » : retour au suivi de cette opportunité
  if (oppReturnToFollowId) {
    const opp = S.opportunites.find(o => o.id === oppReturnToFollowId);
    oppReturnToFollowId = null;
    if (opp) openSuiviDemande(null, opp);
  }
}

// Écrit le besoin saisi dans S, sans fermer la modale — les candidatures ne sont plus gérées
// ici mais dans le suivi (renderOppFollow()). Retourne l'id de l'opportunité, ou null si la
// validation échoue.
function commitOpportuniteFromForm() {
  const id            = document.getElementById('of-id').value;
  const client        = document.getElementById('of-client').value.trim();
  const clientService = document.getElementById('of-service').value.trim();
  const titre         = document.getElementById('of-titre').value.trim();
  const startDate     = document.getElementById('of-start').value;
  const endDate       = document.getElementById('of-end').value;
  const nature        = document.getElementById('of-nature').value;
  const tjm           = parseFloat(document.getElementById('of-tjm').value) || undefined;
  const fte           = parseInt(document.getElementById('of-fte').value) || undefined;
  const limiteUOAn    = parseInt(document.getElementById('of-uo').value) || undefined;
  // Statut : plus saisi ici. Conservé tel quel en édition (il se déduit des candidatures, ou
  // se règle dans le suivi quand il n'y en a aucune) ; « ouvert » à la création.
  const status        = (id && S.opportunites.find(o => o.id === id)?.status) || 'ouvert';
  const commercialId  = document.getElementById('of-commercial').value || undefined;
  // Date + heure de réception de la demande client ('YYYY-MM-DDTHH:MM', heure locale) — distincte
  // de createdAt (date de saisie). Obligatoire à la création seulement : les opportunités saisies
  // avant ce champ restent modifiables sans (elles sont alors exclues de l'indicateur de réactivité).
  const receivedAt    = document.getElementById('of-received').value || undefined;

  clearFieldErrors(['of-client', 'of-start', 'of-end', 'of-received']);
  const missing = [];
  if (!client) missing.push('of-client');
  if (!id && !receivedAt) missing.push('of-received');
  if (missing.length) {
    missing.forEach(id => markFieldInvalid(id, 'Ce champ est obligatoire.'));
    showToast('Merci de compléter les champs obligatoires en surbrillance', 'error');
    document.getElementById(missing[0]).focus();
    return null;
  }
  if (receivedAt && new Date(receivedAt) > new Date()) {
    markFieldInvalid('of-received', 'La date de réception ne peut pas être dans le futur.');
    showToast('La date de réception ne peut pas être dans le futur', 'error');
    document.getElementById('of-received').focus();
    return null;
  }
  if (startDate && endDate && endDate < startDate) {
    markFieldInvalid('of-end', 'La date de fin prévue doit être après la date de début.');
    showToast('La date de fin prévue doit être après la date de début prévue', 'error');
    document.getElementById('of-end').focus();
    return null;
  }

  const oppId = id || genId();
  // createdAt : horodatage immuable, réglé une seule fois — jamais réécrit en édition.
  const existing = id ? S.opportunites.find(o => o.id === id) : null;
  const createdAt = existing ? existing.createdAt : new Date().toISOString().slice(0,10);

  const opp = { id: oppId, client, clientService, titre, startDate, endDate, nature, tjm, fte, limiteUOAn, createdAt, receivedAt, status, commercialId };
  if (id) {
    const i = S.opportunites.findIndex(o => o.id === id);
    if (i >= 0) S.opportunites[i] = opp;
  } else {
    S.opportunites.push(opp);
  }

  // Dès qu'il y a au moins une candidature, le statut de l'opportunité se déduit de leur
  // composition plutôt que de se déclarer à la main (simplification volontaire — la nuance
  // "perdue par le consultant" vs "perdue par le client" est mise de côté pour l'instant, voir
  // BACKLOG.md) : une candidature gagnée suffit à la rendre gagnée ; toutes perdues la rendent
  // perdue ; dès qu'une candidature active (en attente) existe à nouveau, elle redevient
  // ouverte automatiquement. Sans aucune candidature, le statut se règle dans le suivi
  // (« Marquer l'opportunité perdue » / « Rouvrir », followSetOppStatus()).
  recomputeOpportuniteStatus(oppId);

  save();
  return oppId;
}

function saveOpportunite() {
  const isNew = !document.getElementById('of-id').value;
  const oppId = commitOpportuniteFromForm();
  if (oppId === null) return;
  closeModal('opportunite-overlay');
  render();
  showToast('Opportunité enregistrée', 'success');
  // Création : on enchaîne sur le suivi pour positionner un candidat (SLA < 4 h) ;
  // « Modifier le besoin » : retour au suivi d'où l'on venait.
  if (isNew || oppReturnToFollowId === oppId) {
    oppReturnToFollowId = null;
    openSuiviDemande(null, S.opportunites.find(o => o.id === oppId));
  }
}

function deleteOpportunite() {
  const id = document.getElementById('of-id').value;
  if (!id) return;
  const nb = S.candidatures.filter(c=>c.opportuniteId===id).length;
  const msg = 'Supprimer définitivement cette opportunité ? Cette action est irréversible et ne peut pas être annulée.'
    + (nb > 0 ? ` Ses ${nb} candidature(s) associée(s) seront supprimées avec elle.` : '');
  if (!confirm(msg)) return;
  S.candidatures = S.candidatures.filter(c=>c.opportuniteId!==id);
  S.opportunites = S.opportunites.filter(o=>o.id!==id);
  // Supprimée depuis « Modifier le besoin » : plus de suivi où revenir
  oppReturnToFollowId = null;
  save(); closeModal('opportunite-overlay'); closeSuiviDemande(); render();
  showToast('Opportunité supprimée');
}

// ─── SUIVI D'UNE OPPORTUNITÉ — « Suivre la demande » en 2 colonnes ────────────
// decisions/refonte-modale-opportunite/ : la saisie du besoin (modale Opportunité) et le suivi des
// candidats sont séparés. Le suivi est en lecture : en-tête d'état (statut + SLA réactivité), le
// besoin à gauche (« Modifier le besoin » rouvre la saisie), les candidats à droite avec leur
// avancement. Chaque action sur un candidat est ENREGISTRÉE IMMÉDIATEMENT (plus de brouillon),
// puis l'écran est redessiné — une erreur se corrige par « Supprimer » dans le détail.
let oppFollowForm = null;       // { candId, kind: 'push' | 'sout' } ou { kind: 'cand' } : mini-formulaire ouvert
let oppReturnToFollowId = null; // id d'opportunité dont rouvrir le suivi en sortie de « Modifier le besoin »

function followOpp() { return suiviDemandeOpp ? S.opportunites.find(o => o.id === suiviDemandeOpp.id) : null; }
function fmtDT(dt) { return dt ? `${fmtD(dt.slice(0, 10))} à ${dt.slice(11, 16)}` : ''; }
function nowTimeStr() { const n = new Date(); return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`; }

// SLA réactivité — règle du 2026-12-10 (INDICATEURS.md) : SEUL LE TOUT PREMIER ENVOI DE
// L'OPPORTUNITÉ compte (le 1er candidat poussé). Un 2e profil poussé plus tard ou un remplacement
// montrent qu'on a fait le travail mais ne dégradent pas le SLA. Heures calendaires, objectif < 4 h.
// Retourne { any, first: {candId, p} | null, h: délai en heures | null }.
function oppFirstPush(opp) {
  const all = S.candidatures.filter(c => c.opportuniteId === opp.id)
    .flatMap(c => (c.bookPushes || []).map(p => ({ candId: c.id, p })));
  // Un envoi sans heure (saisi avant ce champ) rend l'ordre incertain : non mesurable
  if (!all.length || all.some(x => !x.p.time)) return { any: all.length > 0, first: null, h: null };
  all.sort((a, b) => pushDateTime(a.p) - pushDateTime(b.p));
  const h = opp.receivedAt ? (pushDateTime(all[0].p) - new Date(opp.receivedAt)) / 3600000 : null;
  return { any: true, first: all[0], h: h !== null && h >= 0 ? h : null };
}
function slaTag(h) {
  return h <= REACTIVITE_OBJECTIF_H
    ? `<span class="status-pill pill-cand-gagnee">1er envoi en ${fmtHeures(h)} · SLA tenu</span>`
    : `<span class="status-pill pill-cand-perdue">1er envoi en ${fmtHeures(h)} · SLA dépassé</span>`;
}
// Tant qu'aucun envoi n'est parti : temps restant, ou alerte au-delà de 4 h
function slaPendingTag(opp) {
  if (!opp.receivedAt || opp.status !== 'ouvert') return '';
  const e = (new Date() - new Date(opp.receivedAt)) / 3600000;
  return e <= REACTIVITE_OBJECTIF_H
    ? `<span class="status-pill pill-arrivee">Reçue il y a ${fmtHeures(e)} · ${fmtHeures(REACTIVITE_OBJECTIF_H - e)} restantes</span>`
    : `<span class="status-pill pill-cand-perdue">Reçue il y a ${fmtHeures(e)} · aucun envoi</span>`;
}

// Avancement d'un candidat : Envoi → Soutenance → Décision. Une étape « faite » a sa date ; la
// première étape non faite est l'étape en cours (aria-current), sauf candidature déjà close.
function oppCandSteps(opp, cand, slaH) {
  const pushes = (cand.bookPushes || []).slice().sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  const souts  = (cand.soutenances || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const first  = pushes[0];
  let envoi = 'à faire';
  if (first) {
    envoi = fmtD(first.date) + (first.time ? ' · ' + first.time : '');
    // Délai affiché uniquement pour le candidat qui porte le 1er envoi de l'opportunité (le SLA)
    if (slaH !== null && slaH !== undefined) envoi += ` (${fmtHeures(slaH)})`;
    if (pushes.length > 1) envoi += ` · ${pushes.length} envois`;
  }
  const lastS   = souts[souts.length - 1];
  const decided = cand.status === 'gagnee' || cand.status === 'perdue';
  // Aide à la relance : envoi parti, pas encore de réponse du client (ni soutenance, ni refus)
  const waiting = first && !lastS && cand.status === 'en_attente' ? daysBetweenStr(first.date, todayStr()) : 0;
  const steps = [
    { label: 'Envoi', detail: envoi, done: !!first },
    { label: 'Soutenance', detail: lastS ? `${fmtD(lastS.date)} · ${resultatSoutenanceLabel(lastS.resultat).toLowerCase()}` : waiting > 0 ? `sans réponse depuis ${waiting} j` : 'à venir', done: !!lastS && lastS.resultat !== 'en_attente' },
    { label: 'Décision', detail: cand.status === 'gagnee' ? 'gagnée' : cand.status === 'perdue' ? 'perdue' + (cand.refusedAt ? ' le ' + fmtD(cand.refusedAt) : '') : 'à venir', done: decided },
  ];
  const cur = decided ? -1 : steps.findIndex(s => !s.done);
  return `<ol class="of-steps" aria-label="Avancement">${steps.map((s, i) => `
      <li class="of-step${s.done ? ' is-done' : i === cur ? ' is-current' : ''}"${i === cur ? ' aria-current="step"' : ''}>
        <span class="of-dot" aria-hidden="true"></span>
        <span class="of-step-txt"><b>${s.label}</b><span>${s.detail}</span></span>
      </li>`).join('')}</ol>`;
}

function oppCandCard(opp, cand, fp) {
  // Ce candidat porte-t-il le 1er envoi de l'opportunité (seul compté dans le SLA) ?
  const slaH = fp.first && fp.first.candId === cand.id ? fp.h : null;
  const cons = S.consultants.find(c => c.id === cand.consultantId);
  const name = cons ? cons.name : 'Consultant supprimé';
  const hasPush = (cand.bookPushes || []).length > 0;
  const tag = cand.status === 'gagnee' ? ['pill-cand-gagnee', 'Gagnée']
    : cand.status === 'perdue' ? ['pill-cand-perdue', 'Perdue']
    : !hasPush ? ['pill-arrivee', 'CV à envoyer'] : ['pill-cand-en_attente', 'En attente'];

  // Mission née de cette candidature : résumé + accès à son suivi (mode groupé)
  const prest = cand.status === 'gagnee' && cand.prestationId ? S.prestations.find(p => p.id === cand.prestationId) : null;
  const mission = prest ? `
      <div class="of-mission">
        <span class="status-pill pill-${prestationStatus(prest)}">${statusLabel(prestationStatus(prest))}</span>
        <span>Mission du ${fmtD(prest.startDate)} au ${fmtD(effectiveEnd(prest))}</span>
        <button class="btn-secondary" onclick="followOpenPrestation('${prest.id}')">Voir la prestation</button>
      </div>` : '';

  // Mini-formulaire ouvert sur ce candidat (un seul à la fois dans l'écran)
  let mini = '';
  if (oppFollowForm && oppFollowForm.candId === cand.id && oppFollowForm.kind === 'push') {
    mini = `
      <div class="of-mini">
        <span class="form-label">Ajouter un envoi de CV/book</span>
        <div class="of-mini-row">
          <div class="form-group"><label class="form-label" for="of-push-date">Date d'envoi</label><input type="date" class="form-input" id="of-push-date" value="${todayStr()}" /></div>
          <div class="form-group"><label class="form-label" for="of-push-time">Heure</label><input type="time" class="form-input" id="of-push-time" value="${nowTimeStr()}" /></div>
          <button class="btn-secondary" onclick="followToggleForm('${cand.id}','push')">Annuler</button>
          <button class="btn-primary" onclick="followAddPush('${cand.id}')">Enregistrer l'envoi</button>
        </div>
      </div>`;
  } else if (oppFollowForm && oppFollowForm.candId === cand.id && oppFollowForm.kind === 'sout') {
    // « Demandée le » = réponse positive du client à l'envoi ; « Décision le » seulement si le
    // résultat est déjà connu (délai de réponse client, INDICATEURS.md)
    mini = `
      <div class="of-mini">
        <span class="form-label">Ajouter une soutenance</span>
        <div class="of-mini-row">
          <div class="form-group"><label class="form-label" for="of-sout-requested">Demandée le</label><input type="date" class="form-input" id="of-sout-requested" value="${todayStr()}" /></div>
          <div class="form-group"><label class="form-label" for="of-sout-date">Date de la soutenance</label><input type="date" class="form-input" id="of-sout-date" value="${todayStr()}" /></div>
          <div class="form-group"><label class="form-label" for="of-sout-resultat">Résultat</label>
            <select class="form-select" id="of-sout-resultat" onchange="document.getElementById('of-sout-decided-group').hidden = this.value === 'en_attente'"><option value="en_attente">En attente</option><option value="validee">Validée</option><option value="refusee">Refusée</option></select></div>
          <div class="form-group" id="of-sout-decided-group" hidden><label class="form-label" for="of-sout-decided">Décision le</label><input type="date" class="form-input" id="of-sout-decided" value="${todayStr()}" /></div>
        </div>
        <div class="of-actions">
          <span class="of-spacer"></span>
          <button class="btn-secondary" onclick="followToggleForm('${cand.id}','sout')">Annuler</button>
          <button class="btn-primary" onclick="followAddSout('${cand.id}')">Enregistrer la soutenance</button>
        </div>
      </div>`;
  } else if (oppFollowForm && oppFollowForm.candId === cand.id && oppFollowForm.kind === 'result') {
    const pending = lastPendingSout(cand);
    mini = pending ? `
      <div class="of-mini">
        <span class="form-label">Résultat de la soutenance du ${fmtD(pending.date)}</span>
        <div class="of-mini-row">
          <div class="form-group"><label class="form-label" for="of-res-resultat">Résultat</label>
            <select class="form-select" id="of-res-resultat"><option value="validee">Validée</option><option value="refusee">Refusée</option></select></div>
          <div class="form-group"><label class="form-label" for="of-res-decided">Décision le</label><input type="date" class="form-input" id="of-res-decided" value="${todayStr()}" /></div>
          <button class="btn-secondary" onclick="followToggleForm('${cand.id}','result')">Annuler</button>
          <button class="btn-primary" onclick="followSetResult('${cand.id}')">Enregistrer le résultat</button>
        </div>
      </div>` : '';
  } else if (oppFollowForm && oppFollowForm.candId === cand.id && oppFollowForm.kind === 'lost') {
    // Pré-rempli avec la décision d'une soutenance refusée si elle existe, sinon aujourd'hui
    const refused = (cand.soutenances || []).filter(s => s.resultat === 'refusee' && s.decidedAt).map(s => s.decidedAt).sort().pop();
    mini = `
      <div class="of-mini">
        <span class="form-label">Marquer la candidature perdue</span>
        <div class="of-mini-row">
          <div class="form-group"><label class="form-label" for="of-lost-date">Refus reçu le</label><input type="date" class="form-input" id="of-lost-date" value="${refused || todayStr()}" /></div>
          <button class="btn-secondary" onclick="followToggleForm('${cand.id}','lost')">Annuler</button>
          <button class="btn-primary" onclick="followMarkLost('${cand.id}')">Enregistrer le refus</button>
        </div>
      </div>`;
  }

  // Détail des envois et soutenances, pour corriger une erreur (suppression explicite)
  const nP = (cand.bookPushes || []).length, nS = (cand.soutenances || []).length;
  const history = (nP || nS) ? `
      <details class="of-history">
        <summary>Détail : ${nP} envoi${nP > 1 ? 's' : ''}, ${nS} soutenance${nS > 1 ? 's' : ''}</summary>
        <ul>
          ${(cand.bookPushes || []).map(p => `<li><span>Envoi du ${fmtD(p.date)}${p.time ? ' à ' + p.time : ''}</span><button class="of-link-btn" onclick="followDeletePush('${cand.id}','${p.id}')">Supprimer<span class="visually-hidden"> l'envoi du ${fmtD(p.date)}</span></button></li>`).join('')}
          ${(cand.soutenances || []).map(s => `<li><span>Soutenance du ${fmtD(s.date)}${s.requestedAt ? ` (demandée le ${fmtD(s.requestedAt)})` : ''} · ${resultatSoutenanceLabel(s.resultat).toLowerCase()}${s.decidedAt ? ' le ' + fmtD(s.decidedAt) : ''}</span><button class="of-link-btn" onclick="followDeleteSout('${cand.id}','${s.id}')">Supprimer<span class="visually-hidden"> la soutenance du ${fmtD(s.date)}</span></button></li>`).join('')}
        </ul>
      </details>` : '';

  const actions = cand.status === 'en_attente' ? `
        <button class="btn-secondary" onclick="followToggleForm('${cand.id}','push')">Ajouter un envoi</button>
        ${lastPendingSout(cand)
          ? `<button class="btn-secondary" onclick="followToggleForm('${cand.id}','result')">Saisir le résultat</button>`
          : `<button class="btn-secondary" onclick="followToggleForm('${cand.id}','sout')">Ajouter une soutenance</button>`}
        <span class="of-spacer"></span>
        <button class="btn-secondary" onclick="followRemoveCandidate('${cand.id}')">Retirer</button>
        <button class="btn-secondary" onclick="followToggleForm('${cand.id}','lost')">Perdue</button>
        <button class="btn-primary" onclick="followMarkWon('${cand.id}')">Gagnée</button>`
    : cand.status === 'perdue' ? `
        <span class="of-spacer"></span>
        <button class="btn-secondary" onclick="followRemoveCandidate('${cand.id}')">Retirer</button>
        <button class="btn-secondary" onclick="followReopen('${cand.id}')">Remettre en attente</button>` : '';

  // Avatar à la couleur du consultant, comme dans la colonne de gauche et la Vue liste
  const color = cons ? consColor(cons.id) : 'var(--neutral)';
  const avatar = `<span class="avatar" aria-hidden="true" style="background:${color}22;color:${color}">${cons ? initials(cons.name) : '?'}</span>`;
  return `
    <article class="of-panel" aria-label="Candidat ${name}">
      <div class="of-cand-top">
        ${avatar}
        <div class="of-cand-name"><strong>${name}</strong><small>${cons?.role || ''}</small></div>
        <span class="status-pill ${tag[0]}">${tag[1]}</span>
        ${slaH !== null ? slaTag(slaH) : ''}
      </div>
      ${oppCandSteps(opp, cand, slaH)}
      ${mission}${mini}${history}
      ${actions ? `<div class="of-actions">${actions}</div>` : ''}
    </article>`;
}

function renderOppFollow() {
  const el  = document.getElementById('sd-opp-follow');
  const opp = followOpp();
  if (!opp) { el.innerHTML = ''; return; }
  const cands = S.candidatures.filter(c => c.opportuniteId === opp.id);
  const commercial = S.commerciaux.find(c => c.id === opp.commercialId);
  document.getElementById('suivi-demande-title').textContent = opp.client + (opp.titre ? ' · ' + opp.titre : '');

  const sub = [
    opp.receivedAt ? `Reçue le ${fmtDT(opp.receivedAt)}` : (opp.createdAt ? `Saisie le ${fmtD(opp.createdAt)}` : ''),
    commercial ? commercial.name : '',
    opp.nature ? natureLabel(opp.nature) : '',
  ].filter(Boolean).join(' · ');

  const kv = [
    ['Client', opp.client + (opp.clientService ? ' · ' + opp.clientService : '')],
    ['Profil', opp.titre],
    ['Nature', opp.nature ? natureLabel(opp.nature) : ''],
    ['Commercial', commercial?.name],
    ['Dates envisagées', opp.startDate || opp.endDate ? `${opp.startDate ? fmtD(opp.startDate) : '?'} → ${opp.endDate ? fmtD(opp.endDate) : '?'}` : ''],
    ['Limite d\'UO', opp.limiteUOAn ? `${opp.limiteUOAn} j / an` : ''],
    ['TJM estimé', opp.tjm ? `${opp.tjm.toLocaleString('fr-FR')} €/j${opp.fte ? ' · ' + opp.fte + '/5' : ''}` : ''],
  ].filter(([, v]) => v);

  // Statut manuel seulement quand aucun candidat ne le détermine (recomputeOpportuniteStatus())
  const active = cands.some(c => c.status === 'en_attente');
  const won    = cands.some(c => c.status === 'gagnee');
  const statusAction = (!active && !won && opp.status === 'ouvert')
    ? `<button class="btn-secondary" onclick="followSetOppStatus('abandonne')">Marquer l'opportunité perdue</button>`
    : (!won && opp.status === 'abandonne')
      ? `<button class="btn-secondary" onclick="followSetOppStatus('ouvert')">Rouvrir l'opportunité</button>` : '';

  const used = cands.map(c => c.consultantId);
  const free = S.consultants.filter(c => !used.includes(c.id));
  const addForm = oppFollowForm && oppFollowForm.kind === 'cand' ? `
      <div class="of-mini">
        <div class="of-mini-row">
          <div class="form-group"><label class="form-label" for="of-new-cand">Consultant</label>
            <select class="form-select" id="of-new-cand"><option value="">Choisir un consultant</option>${free.map(c => `<option value="${c.id}">${c.name}</option>`).join('')}</select></div>
          <button class="btn-secondary" onclick="followToggleForm(null,'cand')">Annuler</button>
          <button class="btn-primary" onclick="followAddCandidate()">Ajouter le candidat</button>
        </div>
      </div>` : '';

  // ── Indicateurs de l'opportunité (bande du bas, comme le suivi de prestation)
  const fp = oppFirstPush(opp);
  // Mêmes indicateurs que l'Accueil, limités à cette demande (decisions/accueil-statistiques/)
  const nSent = cands.filter(c => (c.bookPushes || []).length).length;
  const nSout = cands.filter(c => (c.soutenances || []).length).length;
  const nWon  = cands.filter(c => c.status === 'gagnee').length;
  const kpis = `
    <section class="of-kpis" aria-label="Indicateurs de l'opportunité">
      <span class="of-panel-title">Indicateurs de l'opportunité</span>
      <div class="of-kpis-grid">
        ${oppReactiviteCard(opp, 'Réactivité · 1er envoi')}
        ${clientDelaisCard(cands)}
        <div class="stat-card">
          <div class="stat-label-row"><span class="stat-label">Entonnoir</span><span class="ind-tag ind-kpi">KPI</span></div>
          <div class="stat-value">${nSent} → ${nSout} → ${nWon}</div>
          <div class="stat-sub">candidats envoyés → en soutenance → retenus</div>
        </div>
      </div>
    </section>`;

  el.innerHTML = `
    <div class="of-head">
      <span class="of-head-sub">${sub}</span>
      <span class="status-pill pill-opp-${opp.status}">${opportuniteStatusLabel(opp.status)}</span>
    </div>
    <div class="of-cols">
      <aside class="of-side" aria-label="Le besoin">
        <span class="of-panel-title">Le besoin</span>
        <dl class="of-kv">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <button class="btn-secondary" onclick="followEditNeed()">Modifier le besoin</button>
        ${statusAction}
      </aside>
      <div class="of-main">
        <div class="of-cands">
          <div class="of-cands-head">
            <span class="of-panel-title">Candidats (${cands.length})</span>
            ${!fp.any ? slaPendingTag(opp) : ''}
            ${free.length ? `<button class="btn-primary" onclick="followToggleForm(null,'cand')">+ Ajouter un candidat</button>` : ''}
          </div>
          ${addForm}
          ${cands.length ? cands.map(c => oppCandCard(opp, c, fp)).join('') : `<p class="of-empty">Aucun candidat pour l'instant. Objectif : un 1er CV envoyé moins de 4 h après réception.</p>`}
        </div>
        ${kpis}
        <div id="sd-opp-journal"></div>
      </div>
    </div>`;
  renderJournal();
}

// ── Actions du suivi : toutes enregistrées immédiatement ──
function oppFollowCommit(msg) {
  save(); render(); renderOppFollow();
  if (msg) showToast(msg, 'success');
}
function followToggleForm(candId, kind) {
  const same = oppFollowForm && oppFollowForm.kind === kind && oppFollowForm.candId === candId;
  oppFollowForm = same ? null : { candId, kind };
  renderOppFollow();
  const first = document.querySelector('#sd-opp-follow .of-mini input, #sd-opp-follow .of-mini select');
  if (first) first.focus();
}
function followAddCandidate() {
  const opp = followOpp();
  const consultantId = document.getElementById('of-new-cand').value;
  clearFieldErrors(['of-new-cand']);
  if (!consultantId) { markFieldInvalid('of-new-cand'); showToast('Choisissez un consultant', 'error'); document.getElementById('of-new-cand').focus(); return; }
  S.candidatures.push({ id: genId(), opportuniteId: opp.id, consultantId, status: 'en_attente', bookPushes: [], soutenances: [] });
  recomputeOpportuniteStatus(opp.id);
  oppFollowForm = null;
  oppFollowCommit('Candidat ajouté');
}
function followRemoveCandidate(candId) {
  if (!confirm('Retirer ce candidat de l\'opportunité ? Ses envois et soutenances seront supprimés.')) return;
  const cand = S.candidatures.find(c => c.id === candId);
  S.candidatures = S.candidatures.filter(c => c.id !== candId);
  if (cand) recomputeOpportuniteStatus(cand.opportuniteId);
  oppFollowCommit('Candidat retiré');
}
function followAddPush(candId) {
  const cand = S.candidatures.find(c => c.id === candId);
  clearFieldErrors(['of-push-date', 'of-push-time']);
  const date = document.getElementById('of-push-date').value;
  const time = document.getElementById('of-push-time').value;
  if (!date) { markFieldInvalid('of-push-date'); showToast('Saisissez la date d\'envoi', 'error'); document.getElementById('of-push-date').focus(); return; }
  // Heure obligatoire : le SLA réactivité se mesure en heures (INDICATEURS.md)
  if (!time) { markFieldInvalid('of-push-time'); showToast('Saisissez l\'heure d\'envoi', 'error'); document.getElementById('of-push-time').focus(); return; }
  cand.bookPushes = cand.bookPushes || [];
  cand.bookPushes.push({ id: genId(), date, time });
  cand.bookPushes.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  oppFollowForm = null;
  oppFollowCommit('Envoi enregistré');
}
function followDeletePush(candId, pushId) {
  if (!confirm('Supprimer cet envoi ?')) return;
  const cand = S.candidatures.find(c => c.id === candId);
  cand.bookPushes = (cand.bookPushes || []).filter(p => p.id !== pushId);
  oppFollowCommit('Envoi supprimé');
}
// Refuse la saisie et place le curseur sur le champ fautif (mini-formulaires du suivi)
function followFieldError(id, msg) {
  markFieldInvalid(id, msg);
  showToast(msg, 'error');
  document.getElementById(id).focus();
}
function followAddSout(candId) {
  const cand = S.candidatures.find(c => c.id === candId);
  clearFieldErrors(['of-sout-requested', 'of-sout-date', 'of-sout-decided']);
  const requestedAt = document.getElementById('of-sout-requested').value;
  const date = document.getElementById('of-sout-date').value;
  const resultat = document.getElementById('of-sout-resultat').value;
  const decidedAt = resultat === 'en_attente' ? '' : document.getElementById('of-sout-decided').value;
  // Dates obligatoires : elles mesurent le délai de réponse du client (INDICATEURS.md)
  if (!requestedAt) return followFieldError('of-sout-requested', 'Saisissez le jour où le client a demandé la soutenance');
  if (!date) return followFieldError('of-sout-date', 'Saisissez la date de soutenance');
  if (requestedAt > date) return followFieldError('of-sout-requested', 'La demande ne peut pas être après la soutenance');
  if (resultat !== 'en_attente' && !decidedAt) return followFieldError('of-sout-decided', 'Saisissez le jour de la décision');
  if (decidedAt && decidedAt < date) return followFieldError('of-sout-decided', 'La décision ne peut pas être avant la soutenance');
  cand.soutenances = cand.soutenances || [];
  cand.soutenances.push({ id: genId(), date, resultat, requestedAt, ...(decidedAt ? { decidedAt } : {}) });
  cand.soutenances.sort((a, b) => a.date.localeCompare(b.date));
  oppFollowForm = null;
  oppFollowCommit('Soutenance enregistrée');
}
// Dernière soutenance encore sans résultat (« Saisir le résultat »)
function lastPendingSout(cand) {
  return (cand.soutenances || []).filter(s => s.resultat === 'en_attente').sort((a, b) => a.date.localeCompare(b.date)).pop() || null;
}
function followSetResult(candId) {
  const cand = S.candidatures.find(c => c.id === candId);
  const s = cand && lastPendingSout(cand);
  if (!s) return;
  clearFieldErrors(['of-res-decided']);
  const decidedAt = document.getElementById('of-res-decided').value;
  if (!decidedAt) return followFieldError('of-res-decided', 'Saisissez le jour de la décision');
  if (decidedAt < s.date) return followFieldError('of-res-decided', 'La décision ne peut pas être avant la soutenance');
  s.resultat = document.getElementById('of-res-resultat').value;
  s.decidedAt = decidedAt;
  oppFollowForm = null;
  oppFollowCommit('Résultat enregistré');
}
function followDeleteSout(candId, soutId) {
  if (!confirm('Supprimer cette soutenance ?')) return;
  const cand = S.candidatures.find(c => c.id === candId);
  cand.soutenances = (cand.soutenances || []).filter(s => s.id !== soutId);
  oppFollowCommit('Soutenance supprimée');
}
function followMarkLost(candId) {
  const cand = S.candidatures.find(c => c.id === candId);
  if (!cand) return;
  clearFieldErrors(['of-lost-date']);
  const refusedAt = document.getElementById('of-lost-date').value;
  const firstPush = (cand.bookPushes || []).map(p => p.date).sort()[0];
  if (!refusedAt) return followFieldError('of-lost-date', 'Saisissez le jour du refus');
  if (firstPush && refusedAt < firstPush) return followFieldError('of-lost-date', 'Le refus ne peut pas être avant le 1er envoi');
  cand.status = 'perdue';
  cand.refusedAt = refusedAt;
  recomputeOpportuniteStatus(cand.opportuniteId);
  oppFollowForm = null;
  oppFollowCommit('Candidature marquée perdue');
}
function followReopen(candId) {
  const cand = S.candidatures.find(c => c.id === candId);
  if (!cand) return;
  cand.status = 'en_attente';
  delete cand.refusedAt;
  recomputeOpportuniteStatus(cand.opportuniteId);
  oppFollowCommit('Candidature remise en attente');
}
function followSetOppStatus(status) {
  const opp = followOpp();
  if (!opp) return;
  opp.status = status;
  oppFollowCommit(status === 'abandonne' ? 'Opportunité marquée perdue' : 'Opportunité rouverte');
}
function followEditNeed() {
  const opp = followOpp();
  if (!opp) return;
  oppReturnToFollowId = opp.id;
  closeSuiviDemande();
  openOpportuniteModal(opp);
}
// Lien du journal « Renseigner la réception » : ouvre le besoin de cette opportunité, curseur
// dans « Demande reçue le », puis retour à son suivi (comme « Modifier le besoin »)
function journalEditReception(oppId) {
  const opp = S.opportunites.find(o => o.id === oppId);
  if (!opp) return;
  oppReturnToFollowId = opp.id;
  closeSuiviDemande();
  openOpportuniteModal(opp);
  document.getElementById('of-received')?.focus();
}
function followOpenPrestation(prestId) {
  const prest = S.prestations.find(p => p.id === prestId);
  if (!prest) return;
  closeSuiviDemande();
  openSuiviDemande(prest, null);
}

// Gagnée : ouvre la fiche Prestation pré-remplie depuis l'opportunité ; la candidature passe à
// « gagnée » à l'enregistrement de la prestation (modalWonCandidatureId, commitPrestationFromForm()).
function followMarkWon(candId) {
  const cand = S.candidatures.find(c => c.id === candId);
  const opp  = followOpp();
  if (!cand || !cand.consultantId || !opp) return;
  closeSuiviDemande();
  render();
  // Ordre important : modalWonCandidatureId doit être fixé APRÈS l'appel à openPrestModal,
  // qui le remet lui-même à null en entrée (voir openPrestModal) pour tout autre usage de la modale.
  openPrestModal(null, cand.consultantId);
  modalWonCandidatureId = candId;
  document.getElementById('f-client').value  = opp.client;
  document.getElementById('f-service').value = opp.clientService || '';
  if (opp.startDate) document.getElementById('f-start').value  = opp.startDate;
  if (opp.endDate)   document.getElementById('f-end').value    = opp.endDate;
  if (opp.nature)    document.getElementById('f-nature').value = opp.nature;
  if (opp.titre)     document.getElementById('f-titre').value  = opp.titre;
  if (opp.tjm)       document.getElementById('f-tjm').value    = opp.tjm;
  if (opp.fte)       document.getElementById('f-fte').value    = opp.fte;
  if (opp.limiteUOAn) document.getElementById('f-uo').value    = opp.limiteUOAn;
  if (opp.commercialId) document.getElementById('f-commercial').value = opp.commercialId;
  document.getElementById('f-opportunite-id').value = opp.id;
  showOriginBannerLinked();
  // f-opportunite-id vient d'être renseigné : on relance le verrouillage (openPrestModal() l'a
  // déjà fait, mais avant que cet id ne soit connu — il voyait encore une création "directe").
  updateLockedSections();
  // Les préremplissages ci-dessus arrivent après le updateBadges() d'openPrestModal() : relancé
  // pour que statut/marge/TJM reflètent ces valeurs dès l'ouverture.
  updateBadges();
  // Instantané anti-perte (cancelPrestModal()) recapturé : sinon les préremplissages seraient vus
  // comme une modification de l'utilisateur.
  prestModalSnapshot = prestFormState();
}

// ─── SUIVI D'UNE PRESTATION — même gabarit que le suivi d'opportunité ─────────
// decisions/refonte-modale-opportunite/ (étape 2) : en-tête (ce qui vaut pour toute la
// prestation), « La prestation » en lecture à gauche, une carte par consultant à droite, puis
// indicateurs, graphiques et chronologie en bas (renderSuiviDemandeGroupKpis/Charts/Timeline,
// inchangés). Fin, relais, pause et absences se lisent PAR CONSULTANT. Les actions rapides
// (prolonger, pause, reprise, sortie anticipée) sont enregistrées immédiatement.
let prestFollowForm = null; // { prestId, kind: 'prolong' | 'sortie' | 'pause' | 'reprise' }

// Opportunité d'origine d'une prestation : lien direct (opportuniteId) ou, à défaut, via la
// candidature gagnée qui pointe vers elle (prestationId) — les deux existent dans les données.
function prestOriginOpp(p) {
  const id = p.opportuniteId || S.candidatures.find(c => c.prestationId === p.id)?.opportuniteId;
  return id ? (S.opportunites.find(o => o.id === id) || null) : null;
}
function prestOriginOpps(prests) {
  return [...new Map(prests.map(prestOriginOpp).filter(Boolean).map(o => [o.id, o])).values()];
}

function prestFollowPrests() {
  if (!suiviDemandeGroupEntity) return [];
  return prestationsForEntity(suiviDemandeGroupEntity.client, suiviDemandeGroupEntity.clientService);
}
function addMonthsStr(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00'); d.setMonth(d.getMonth() + n);
  return localDateStr(d);
}
function daysBetweenStr(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }

// Étiquette fin + relais d'un consultant — rejoint le SLA intercontrat (INDICATEURS.md) :
// relais assuré (une autre mission prend la suite), en placement (candidature en attente),
// sans relais (alerte dans l'horizon des 3 mois).
function prestEndTag(p) {
  const end = effectiveEnd(p), today = todayStr();
  if (!end || end < today) return '';
  const days = daysBetweenStr(today, end);
  const covered = S.prestations.some(q => q.consultantId === p.consultantId && q.id !== p.id && effectiveEnd(q) > end);
  const placing = S.candidatures.some(cd => cd.consultantId === p.consultantId && cd.status === 'en_attente');
  const when = days === 0 ? 'Fin aujourd\'hui' : `Fin dans ${days} j`;
  if (covered) return `<span class="status-pill pill-cand-gagnee">${when} · relais assuré</span>`;
  if (placing) return `<span class="status-pill pill-arrivee">${when} · relais en placement</span>`;
  if (days <= INTERCONTRAT_HORIZON_J) return `<span class="status-pill pill-cand-perdue">${when} · sans relais</span>`;
  return `<span class="status-pill pill-terminee">${when}</span>`;
}

// Avancement : Démarrage → En mission / Pause client → Fin (prévue, prolongée ou anticipée)
function prestSteps(p, cons) {
  const today = todayStr(), end = effectiveEnd(p);
  const started = p.startDate <= today, done = end && end < today;
  const pause = activePause(p, today);
  const total = end ? daysBetweenStr(p.startDate, end) + 1 : null;
  const abs = absenceDaysTotal(p, cons), pds = pauseDaysTotal(p);
  const extras = [abs ? `${fmtDaysCount(abs)} j d'absence` : '', pds ? `${pds} j de pause` : ''].filter(Boolean).join(' · ');
  const endEvt = lastEndEvent(p);
  const middle = pause
    ? { label: 'Pause client', detail: `depuis le ${fmtD(pause.date)}${pause.resumeDate ? ' · reprise le ' + fmtD(pause.resumeDate) : ''}${pause.scope === 'consultant' ? '' : ' · toute la prestation'}` }
    : { label: 'En mission', detail: done ? `${total} j${extras ? ' · ' + extras : ''}` : started ? `jour ${daysBetweenStr(p.startDate, today) + 1}${total ? ' sur ' + total : ''}${extras ? ' · ' + extras : ''}` : 'à venir' };
  const steps = [
    { label: 'Démarrage', detail: fmtD(p.startDate), done: started },
    { ...middle, done },
    { label: endEvt?.type === 'prolongation' ? 'Fin prolongée' : endEvt?.type === 'sortie_anticipee' ? 'Sortie anticipée' : 'Fin prévue', detail: end ? fmtD(end) : 'non définie', done },
  ];
  const cur = done ? -1 : started ? 1 : 0;
  return `<ol class="of-steps" aria-label="Avancement de la mission">${steps.map((s, i) => `
      <li class="of-step${s.done ? ' is-done' : i === cur ? ' is-current' : ''}"${i === cur ? ' aria-current="step"' : ''}>
        <span class="of-dot" aria-hidden="true"></span>
        <span class="of-step-txt"><b>${s.label}</b><span>${s.detail}</span></span>
      </li>`).join('')}</ol>`;
}

function prestMiniForm(p) {
  if (!prestFollowForm || prestFollowForm.prestId !== p.id) return '';
  const end = effectiveEnd(p) || todayStr();
  const k = prestFollowForm.kind;
  const field = (id, label, type, value) => `<div class="form-group"><label class="form-label" for="${id}">${label}</label><input type="${type}" class="form-input" id="${id}" value="${value}" /></div>`;
  const forms = {
    prolong: ['Prolonger la mission', field('pf-date', 'Nouvelle date de fin', 'date', addMonthsStr(end, 3)), 'Enregistrer la prolongation'],
    sortie:  ['Sortie anticipée', field('pf-date', 'Date de sortie', 'date', todayStr()), 'Enregistrer la sortie'],
    pause:   ['Mettre en pause ce consultant', field('pf-date', 'Début de la pause', 'date', todayStr()) + field('pf-resume', 'Reprise prévue (facultatif)', 'date', ''), 'Enregistrer la pause'],
    reprise: ['Reprendre la mission', field('pf-date', 'Date de reprise', 'date', todayStr()), 'Enregistrer la reprise'],
  };
  const [title, fields, save] = forms[k];
  return `
      <div class="of-mini">
        <span class="form-label">${title}</span>
        <div class="of-mini-row">
          ${fields}
          <button class="btn-secondary" onclick="prestToggleForm('${p.id}','${k}')">Annuler</button>
          <button class="btn-primary" onclick="prestSubmitForm('${p.id}')">${save}</button>
        </div>
      </div>`;
}

function prestCard(p) {
  const cons = S.consultants.find(c => c.id === p.consultantId);
  const name = cons ? cons.name : 'Consultant supprimé';
  const today = todayStr();
  const st = p.startDate > today ? 'a_venir' : prestationStatus(p);
  const stTag = st === 'a_venir' ? '<span class="status-pill pill-cand-en_attente">À venir</span>'
    : `<span class="status-pill pill-${st}">${statusLabel(st)}</span>`;
  const color = cons ? consColor(cons.id) : 'var(--neutral)';
  const nature = p.nature || 'mission';
  const price = nature === 'forfait' ? (p.prixForfait ? `forfait ${p.prixForfait.toLocaleString('fr-FR')} €` : 'forfait')
    : nature === 'projet_interne' ? 'projet interne' : (currentTjm(p) ? `${currentTjm(p).toLocaleString('fr-FR')} €/j` : '');
  const pause = activePause(p, today);
  const actions = st === 'terminee' ? `
        <button class="btn-secondary" onclick="editConsultantFromSuiviDemande('${p.id}')">Modifier la mission</button>` : `
        <button class="btn-secondary" onclick="editConsultantFromSuiviDemande('${p.id}')">Modifier la mission</button>
        <span class="of-spacer"></span>
        ${!pause ? `<button class="btn-secondary" onclick="prestToggleForm('${p.id}','pause')">Mettre en pause</button>`
          : pause.scope === 'consultant' ? `<button class="btn-secondary" onclick="prestToggleForm('${p.id}','reprise')">Reprendre</button>`
          : `<span class="of-muted">Pause de toute la prestation : reprise dans les Réglages</span>`}
        <button class="btn-secondary" onclick="prestToggleForm('${p.id}','sortie')">Sortie anticipée</button>
        <button class="btn-primary" onclick="prestToggleForm('${p.id}','prolong')">Prolonger</button>`;
  return `
    <article class="of-panel" aria-label="Consultant ${name}">
      <div class="of-cand-top">
        <span class="avatar" aria-hidden="true" style="background:${color}22;color:${color}">${cons ? initials(cons.name) : '?'}</span>
        <div class="of-cand-name"><strong>${name}</strong><small>${[p.titre || cons?.role, price, p.fte && p.fte < 5 ? p.fte + '/5' : ''].filter(Boolean).join(' · ')}</small></div>
        ${stTag}
        ${prestEndTag(p)}
      </div>
      ${prestSteps(p, cons)}
      ${prestMiniForm(p)}
      <div class="of-actions">${actions}</div>
    </article>`;
}

function renderPrestFollow() {
  const prests = prestFollowPrests();
  if (!prests.length) {
    ['sd-prest-head', 'sd-prest-side', 'sd-prest-cards'].forEach(id => { document.getElementById(id).innerHTML = ''; });
    return;
  }
  const today = todayStr();
  const ref = prests[0];
  const commercial = S.commerciaux.find(c => c.id === ref.commercialId);
  const nature = ref.nature || 'mission';
  document.getElementById('suivi-demande-title').textContent = ref.client + (ref.clientService ? ' · ' + ref.clientService : '');

  // En-tête : uniquement ce qui vaut pour toute la prestation — la répartition des consultants
  const states = prests.map(p => p.startDate > today ? 'a_venir' : prestationStatus(p));
  const count = s => states.filter(x => x === s).length;
  const pill = (s, cls, one, many) => { const n = count(s); return n ? `<span class="status-pill ${cls}">${n} ${n > 1 ? many : one}</span>` : ''; };
  const opps = prestOriginOpps(prests);
  const sub = [natureLabel(nature), commercial?.name, opps.length ? `issue de l'opportunité « ${opps.map(o => o.titre || o.client).join(' », « ')} »` : 'créée directement'].filter(Boolean).join(' · ');

  const minStart = prests.reduce((m, p) => (!m || p.startDate < m) ? p.startDate : m, null);
  const maxEnd = prests.reduce((m, p) => { const e = effectiveEnd(p); return (!m || e > m) ? e : m; }, null);
  const several = new Set(prests.map(p => p.startDate + effectiveEnd(p))).size > 1;
  const joursRestants = Math.round((new Date(maxEnd + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
  const kv = [
    ['Client', ref.client + (ref.clientService ? ' · ' + ref.clientService : '')],
    ['Nature', natureLabel(nature)],
    ['Commercial', commercial?.name],
    ['Période', `${fmtD(minStart)} → ${fmtD(maxEnd)}<br><small class="of-muted">${[several ? 'selon le consultant' : '', joursRestants >= 0 ? `${joursRestants} jour${joursRestants > 1 ? 's' : ''} restant${joursRestants > 1 ? 's' : ''}` : 'terminée'].filter(Boolean).join(' · ')}</small>`],
    ['Limite d\'UO', ref.limiteUOAn ? `${ref.limiteUOAn} j / an` : 'Aucune'],
  ].filter(([, v]) => v);

  // Cartes : missions actives par date de fin, puis terminées
  const sorted = prests.slice().sort((a, b) => {
    const ta = effectiveEnd(a) < today, tb = effectiveEnd(b) < today;
    return ta !== tb ? (ta ? 1 : -1) : (effectiveEnd(a) || '').localeCompare(effectiveEnd(b) || '');
  });

  // Trois zones remplies séparément : indicateurs, graphiques et journal (même colonne de droite,
  // index.html) ne sont pas redessinés à chaque ouverture d'une action rapide
  document.getElementById('sd-prest-head').innerHTML = `
      <span class="of-head-sub">${sub}</span>
      ${pill('en_cours', 'pill-en_cours', 'consultant en cours', 'consultants en cours')}
      ${pill('en_pause', 'pill-en_pause', 'consultant en pause', 'consultants en pause')}
      ${pill('a_venir', 'pill-cand-en_attente', 'consultant à venir', 'consultants à venir')}
      ${pill('terminee', 'pill-terminee', 'mission terminée', 'missions terminées')}`;
  document.getElementById('sd-prest-side').innerHTML = `
      <span class="of-panel-title">La prestation</span>
      <dl class="of-kv">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <button class="btn-secondary" onclick="openReglagesFromSuiviDemande()">Réglages de la prestation</button>
      ${opps.map(o => `<button class="btn-secondary" onclick="viewOriginOpportunite('${o.id}')">Voir l'opportunité d'origine</button>`).join('')}`;
  document.getElementById('sd-prest-cards').innerHTML = `
      <div class="of-cands-head"><span class="of-panel-title">Consultants staffés (${prests.length})</span></div>
      ${sorted.map(prestCard).join('')}`;
}

// Redessine tout le suivi (cartes + indicateurs, graphiques, chronologie du bas)
function refreshPrestFollow() {
  const prests = prestFollowPrests();
  renderPrestFollow();
  if (!prests.length) return;
  renderSuiviDemandeGroupKpis(prests);
  renderSuiviDemandeGroupCharts(prests);
  renderJournal(); // remplace la frise (renderSuiviDemandeGroupTimeline) dans #sd-timeline
}

function prestToggleForm(prestId, kind) {
  const same = prestFollowForm && prestFollowForm.prestId === prestId && prestFollowForm.kind === kind;
  prestFollowForm = same ? null : { prestId, kind };
  renderPrestFollow();
  const first = document.querySelector('#sd-prest-follow .of-mini input');
  if (first) first.focus();
}

// Valide et enregistre l'action rapide ouverte — mêmes règles de dates que la fiche Prestation
function prestSubmitForm(prestId) {
  const p = S.prestations.find(x => x.id === prestId);
  if (!p || !prestFollowForm) return;
  const k = prestFollowForm.kind;
  const date = document.getElementById('pf-date').value;
  const end = effectiveEnd(p);
  const fail = (msg) => { markFieldInvalid('pf-date', msg); showToast(msg, 'error'); document.getElementById('pf-date').focus(); };
  clearFieldErrors(['pf-date', 'pf-resume']);
  if (!date) return fail('Saisissez une date.');
  p.missionEvents = p.missionEvents || [];
  let msg;
  if (k === 'prolong') {
    if (end && date <= end) return fail(`La nouvelle fin doit être après le ${fmtD(end)}.`);
    p.missionEvents.push({ id: genId(), type: 'prolongation', date });
    msg = 'Prolongation enregistrée';
  } else if (k === 'sortie') {
    if (date < p.startDate) return fail('La sortie ne peut pas précéder le démarrage.');
    if (end && date >= end) return fail(`La sortie anticipée doit être avant la fin prévue (${fmtD(end)}).`);
    p.missionEvents.push({ id: genId(), type: 'sortie_anticipee', date });
    msg = 'Sortie anticipée enregistrée';
  } else if (k === 'pause') {
    const resume = document.getElementById('pf-resume').value;
    if (date < p.startDate || (end && date > end)) return fail('La pause doit commencer pendant la mission.');
    if (resume && resume <= date) { markFieldInvalid('pf-resume'); showToast('La reprise doit être après le début de la pause', 'error'); return; }
    // Pause de CE consultant seulement (scope) : les Réglages ne gèrent que les pauses communes
    p.missionEvents.push({ id: genId(), type: 'pause', date, scope: 'consultant', ...(resume ? { resumeDate: resume } : {}) });
    msg = 'Pause enregistrée';
  } else if (k === 'reprise') {
    // Seule une pause individuelle se reprend ici ; une pause commune se gère dans les Réglages
    // (sinon sa copie modifiée sur ce consultant entrerait en doublon au prochain enregistrement).
    const pause = activePause(p, todayStr());
    if (!pause || pause.scope !== 'consultant') { prestFollowForm = null; renderPrestFollow(); return; }
    if (date <= pause.date) return fail(`La reprise doit être après le début de la pause (${fmtD(pause.date)}).`);
    pause.resumeDate = date;
    msg = 'Reprise enregistrée';
  }
  p.missionEvents.sort((a, b) => a.date.localeCompare(b.date));
  prestFollowForm = null;
  save(); render(); refreshPrestFollow();
  showToast(msg, 'success');
}

// ─── JOURNAL — remplace la frise dans les deux suivis (décision du 2026-12-10) ─
// Une liste datée, du plus récent au plus ancien, groupée par mois (« À venir » en tête) : type
// d'événement écrit en clair, personne concernée, détail court, filtre par personne. Seuls des
// événements réellement datés y figurent (la date de DÉCISION d'une prolongation ou d'un gain
// n'est pas enregistrée : on montre la date d'effet). Les périodes de chacun se regardent dans
// le Gantt (« Voir dans le Gantt »). Les lignes « toute la demande » (p: 'all') restent visibles
// quel que soit le filtre.
let journalFilter = 'all';

// Événements de l'avant-gain : demande reçue, envois, soutenances (une ou plusieurs opportunités)
function journalOppEvents(opps) {
  const ev = [];
  opps.forEach(opp => {
    if (opp.receivedAt) ev.push({ at: opp.receivedAt, p: 'all', type: 'Demande reçue', who: opp.client + (opp.titre ? ' · ' + opp.titre : '') });
    else if (opp.createdAt) ev.push({ at: opp.createdAt, p: 'all', type: 'Demande saisie', who: opp.client + (opp.titre ? ' · ' + opp.titre : ''), detail: 'date de réception inconnue, réactivité non mesurée',
      action: { label: 'Renseigner la réception', onclick: `journalEditReception('${opp.id}')` } });
    const fp = oppFirstPush(opp);
    S.candidatures.filter(c => c.opportuniteId === opp.id).forEach(c => {
      const who = S.consultants.find(x => x.id === c.consultantId)?.name || 'Consultant supprimé';
      (c.bookPushes || []).forEach(pu => {
        const isFirst = fp.first && fp.first.p.id === pu.id && fp.h !== null;
        ev.push({ at: pu.date + (pu.time ? 'T' + pu.time : ''), p: c.consultantId, type: 'Envoi de CV', mark: 'envoi', who,
          detail: isFirst ? `1er envoi : ${fmtHeures(fp.h)} · SLA ${fp.h <= REACTIVITE_OBJECTIF_H ? 'tenu' : 'dépassé'}` : '' });
      });
      (c.soutenances || []).forEach(s => {
        const label = s.resultat === 'validee' ? 'Soutenance validée' : s.resultat === 'refusee' ? 'Soutenance refusée' : 'Soutenance';
        const mark = s.resultat === 'validee' ? 'ok' : s.resultat === 'refusee' ? 'ko' : '';
        if (s.requestedAt) ev.push({ at: s.requestedAt, p: c.consultantId, type: 'Soutenance demandée', who, detail: `par le client, pour le ${fmtD(s.date)}` });
        if (s.decidedAt) {
          // Résultat daté : l'entretien et la décision sont deux lignes, chacune à son jour
          ev.push({ at: s.date, p: c.consultantId, type: 'Soutenance', who, detail: '' });
          ev.push({ at: s.decidedAt, p: c.consultantId, type: label, mark, who, detail: `décision ${daysBetweenStr(s.date, s.decidedAt)} j après la soutenance` });
        } else {
          ev.push({ at: s.date, p: c.consultantId, type: label, mark, who,
            detail: s.resultat === 'en_attente' ? 'résultat en attente' : (c.status === 'perdue' && s.resultat === 'refusee' && !c.refusedAt ? 'candidat non retenu' : '') });
        }
      });
      if (c.refusedAt) ev.push({ at: c.refusedAt, p: c.consultantId, type: 'Refus du client', mark: 'ko', who, detail: 'candidat non retenu' });
    });
  });
  return ev;
}

// Événements de mission : démarrage, absences, pauses et reprises, fin (prévue, prolongée, anticipée)
function journalPrestEvents(prests) {
  const ev = [];
  const commonPauses = new Set();
  prests.forEach(p => {
    const cons = S.consultants.find(x => x.id === p.consultantId);
    const who = cons ? cons.name : 'Consultant supprimé';
    const opp = prestOriginOpp(p);
    ev.push({ at: p.startDate, p: p.consultantId, type: 'Démarrage', mark: 'ok', who,
      detail: opp ? `issu de l'opportunité « ${opp.titre || opp.client} »` : 'ajouté directement à la prestation' });
    const end = effectiveEnd(p);
    (cons?.absences || []).filter(a => a.endDate >= p.startDate && (!end || a.startDate <= end)).forEach(a => {
      const n = a.period ? 0.5 : daysBetweenStr(a.startDate, a.endDate) + 1;
      ev.push({ at: a.startDate, p: p.consultantId, type: 'Absence', who,
        detail: a.period ? `demi-journée (${a.period === 'matin' ? 'matin' : 'après-midi'})` : a.startDate === a.endDate ? '1 j' : `du ${fmtD(a.startDate)} au ${fmtD(a.endDate)} · ${fmtDaysCount(n)} j` });
    });
    (p.missionEvents || []).filter(e => e.type === 'pause').forEach(e => {
      const individual = e.scope === 'consultant';
      // Une pause commune est copiée sur chaque consultant : une seule ligne « toute la prestation »
      if (!individual) { if (commonPauses.has(e.date)) return; commonPauses.add(e.date); }
      const pKey = individual ? p.consultantId : 'all';
      const whoP = individual ? who : 'Toute la prestation';
      ev.push({ at: e.date, p: pKey, type: 'Pause client', mark: 'pause', who: whoP,
        detail: `${individual ? 'pause individuelle' : 'pause commune'}${e.resumeDate ? ' · reprise ' + (e.resumeDate > todayStr() ? 'prévue ' : '') + 'le ' + fmtD(e.resumeDate) : ' · reprise non connue'}` });
      if (e.resumeDate) ev.push({ at: e.resumeDate, p: pKey, type: e.resumeDate > todayStr() ? 'Reprise prévue' : 'Reprise', mark: 'pause', who: whoP, detail: 'fin de la pause' });
    });
    if (end) {
      const endEvt = lastEndEvent(p);
      const future = end > todayStr();
      const type = endEvt?.type === 'sortie_anticipee' ? 'Sortie anticipée' : endEvt?.type === 'prolongation' ? (future ? 'Fin prolongée' : 'Fin de mission (prolongée)') : (future ? 'Fin prévue' : 'Fin de mission');
      ev.push({ at: end, p: p.consultantId, type, mark: 'fin', who,
        detail: endEvt ? `fin initiale le ${fmtD(p.endDate)}` : '' });
    }
  });
  return ev;
}

function journalHtml(events, people) {
  const today = todayStr();
  const visible = events.filter(e => journalFilter === 'all' || e.p === 'all' || e.p === journalFilter);
  visible.sort((a, b) => b.at.localeCompare(a.at));
  // Groupes : « À venir » puis un groupe par mois, du plus récent au plus ancien
  const groups = [];
  visible.forEach(e => {
    const key = e.at.slice(0, 10) > today ? 'À venir'
      : new Date(e.at.slice(0, 10) + 'T00:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    let g = groups.find(x => x.key === key);
    if (!g) groups.push(g = { key, rows: [] });
    g.rows.push(e);
  });
  const when = e => e.at.length > 10 ? `${fmtD(e.at.slice(0, 10))} · ${e.at.slice(11, 16)}` : fmtD(e.at);
  const filters = people.length > 1 ? `
      <div class="filter-track journal-filters" role="group" aria-label="Filtrer le journal par personne">
        <button type="button" class="filter-btn${journalFilter === 'all' ? ' active' : ''}" aria-pressed="${journalFilter === 'all'}" onclick="setJournalFilter('all')">Tous</button>
        ${people.map(pp => `<button type="button" class="filter-btn${journalFilter === pp.id ? ' active' : ''}" aria-pressed="${journalFilter === pp.id}" onclick="setJournalFilter('${pp.id}')">${pp.label}</button>`).join('')}
      </div>` : '';
  const onlyCommon = journalFilter !== 'all' && !visible.some(e => e.p !== 'all');
  return `
    <section class="journal" aria-label="Journal">
      <div class="journal-head">
        <span class="of-panel-title">Journal</span>
        <button class="btn-secondary" onclick="journalOpenGantt()">Voir dans le Gantt</button>
      </div>
      ${filters}
      ${groups.map(g => `
        <div class="j-group">
          <h4 class="j-month">${g.key}</h4>
          <ol class="j-list">${g.rows.map(e => `
            <li class="j-row">
              <time datetime="${e.at}">${when(e)}</time>
              <div class="j-body">
                <span class="j-type"><span class="j-mark${e.mark ? ' ' + e.mark : ''}" aria-hidden="true"></span>${e.type}</span>
                <span>${e.who}</span>
                ${e.detail ? `<span class="j-detail">${e.detail}</span>` : ''}
                ${e.action ? `<button type="button" class="of-link-btn" onclick="${e.action.onclick}">${e.action.label}</button>` : ''}
              </div>
            </li>`).join('')}</ol>
        </div>`).join('')}
      ${!visible.length || onlyCommon ? `<p class="of-empty">Aucun événement pour cette personne pour l'instant.</p>` : ''}
    </section>`;
}

// Remplit le journal du suivi ouvert : opportunité (avant-gain) ou prestation (toute l'histoire)
function renderJournal() {
  const followOppNow = followOpp();
  if (followOppNow && !suiviDemandeGroupEntity) {
    const el = document.getElementById('sd-opp-journal');
    if (!el) return;
    const people = S.candidatures.filter(c => c.opportuniteId === followOppNow.id)
      .map(c => ({ id: c.consultantId, label: S.consultants.find(x => x.id === c.consultantId)?.name || 'Consultant supprimé' }));
    el.innerHTML = journalHtml(journalOppEvents([followOppNow]), people);
    return;
  }
  const prests = prestFollowPrests();
  const el = document.getElementById('sd-timeline');
  if (!prests.length || !el) return;
  const opps = prestOriginOpps(prests);
  const staffed = new Set(prests.map(p => p.consultantId));
  const people = [
    ...[...staffed].map(id => ({ id, label: S.consultants.find(x => x.id === id)?.name || 'Consultant supprimé' })),
    // Candidats non retenus des opportunités d'origine : filtrables, signalés comme tels
    ...[...new Set(S.candidatures.filter(c => opps.some(o => o.id === c.opportuniteId) && !staffed.has(c.consultantId)).map(c => c.consultantId))]
      .map(id => ({ id, label: (S.consultants.find(x => x.id === id)?.name || 'Consultant supprimé') + ', non retenu' })),
  ];
  el.innerHTML = journalHtml([...journalOppEvents(opps), ...journalPrestEvents(prests)], people);
}

function setJournalFilter(key) {
  journalFilter = key;
  renderJournal();
}

// Les périodes de chacun se lisent dans la Timeline Gantt (vue par client). Pas encore de filtre
// sur un seul client dans le Gantt : la ligne du client y est visible parmi les autres.
function journalOpenGantt() {
  closeSuiviDemande();
  switchView('gantt');
  setViewMode('clients');
}

// ─── RÉGLAGES DE LA PRESTATION — entité (client+clientService), réglages partagés par tous
// les consultants staffés dessus (voir decisions/vue-prestation-macro-micro/). Toujours ouverte
// depuis "Suivre la demande" (mode groupé) — ferme celle-ci avant, la rouvre après
// (suiviDemandeReturnEntity/returnToSuiviDemande(), mécanique commune à cette modale et à
// l'édition individuelle d'un consultant depuis la liste micro).
let suiviDemandeReturnEntity = null; // {client, clientService} | null
let modalPrestationReglagesPauses = []; // [{id, type:'pause', date, resumeDate?}]

function returnToSuiviDemande() {
  if (!suiviDemandeReturnEntity) return;
  const { client, clientService } = suiviDemandeReturnEntity;
  suiviDemandeReturnEntity = null;
  const ref = prestationsForEntity(client, clientService)[0];
  if (ref) openSuiviDemande(ref, null);
}

function openPrestationReglagesModal(client, clientService) {
  clearFieldErrors(['pr-client']);
  document.getElementById('pr-original-client').value = client;
  document.getElementById('pr-original-client-service').value = clientService || '';
  document.getElementById('pr-client').value = client;
  document.getElementById('pr-client-service').value = clientService || '';
  const siblings = prestationsForEntity(client, clientService);
  const ref = siblings[0] || {};
  document.getElementById('pr-nature').value = ref.nature || 'mission';
  document.getElementById('pr-uo').value = ref.limiteUOAn || '';
  populateCommercialSelect('pr-commercial', ref.commercialId || '');

  // Fusionne les pauses COMMUNES déjà présentes (en théorie identiques sur chaque enregistrement
  // frère, du fait de la propagation) — dédupliquées par date d'effet. Les pauses individuelles
  // (scope: 'consultant', posées depuis la carte ou la fiche d'un consultant) n'y figurent pas.
  const seen = new Set();
  modalPrestationReglagesPauses = [];
  siblings.forEach(p => (p.missionEvents || []).filter(e => e.type === 'pause' && e.scope !== 'consultant').forEach(e => {
    if (seen.has(e.date)) return;
    seen.add(e.date);
    modalPrestationReglagesPauses.push({ ...e });
  }));
  modalPrestationReglagesPauses.sort((a, b) => a.date.localeCompare(b.date));
  renderPrestationReglagesPauses();

  document.getElementById('prestation-reglages-overlay').classList.add('open');
  openModalA11y('prestation-reglages-overlay');
}

function addPrestationReglagesPause() {
  const date       = document.getElementById('pr-pause-date').value;
  const resumeDate = document.getElementById('pr-pause-resume').value;
  if (!date) { showToast('Saisissez une date d\'effet', 'error'); return; }
  if (resumeDate && resumeDate <= date) {
    showToast('La date de reprise doit être après la date d\'effet', 'error'); return;
  }
  modalPrestationReglagesPauses = modalPrestationReglagesPauses.filter(e => e.date !== date);
  modalPrestationReglagesPauses.push({ id: genId(), type: 'pause', date, ...(resumeDate ? { resumeDate } : {}) });
  modalPrestationReglagesPauses.sort((a, b) => a.date.localeCompare(b.date));
  document.getElementById('pr-pause-date').value   = '';
  document.getElementById('pr-pause-resume').value = '';
  renderPrestationReglagesPauses();
}

function removePrestationReglagesPause(id) {
  if (!confirm('Supprimer cette pause ?')) return;
  modalPrestationReglagesPauses = modalPrestationReglagesPauses.filter(e => e.id !== id);
  renderPrestationReglagesPauses();
}

function renderPrestationReglagesPauses() {
  const el = document.getElementById('pr-pause-list');
  el.innerHTML = '';
  if (!modalPrestationReglagesPauses.length) {
    el.innerHTML = `<div style="font-size:var(--text-sm);color:var(--text-muted);padding:6px 0 10px">Aucune pause.</div>`;
    return;
  }
  modalPrestationReglagesPauses.forEach(e => {
    el.innerHTML += `
      <div class="revision-item">
        <span class="revision-date">${fmtD(e.date)}${e.resumeDate ? ` → reprise ${fmtD(e.resumeDate)}` : ' (reprise non connue)'}</span>
        <button class="btn-icon" onclick="removePrestationReglagesPause('${e.id}')" title="Supprimer" aria-label="Supprimer cette pause" style="width:22px;height:22px;font-size:var(--text-sm)">×</button>
      </div>`;
  });
}

function cancelPrestationReglagesModal() {
  closeModal('prestation-reglages-overlay');
  returnToSuiviDemande();
}

function savePrestationReglages() {
  const originalClient        = document.getElementById('pr-original-client').value;
  const originalClientService = document.getElementById('pr-original-client-service').value;
  const client        = document.getElementById('pr-client').value.trim();
  const clientService = document.getElementById('pr-client-service').value.trim();
  const nature        = document.getElementById('pr-nature').value;
  const limiteUOAn    = parseInt(document.getElementById('pr-uo').value) || undefined;
  const commercialId  = document.getElementById('pr-commercial').value || undefined;
  const pauses        = modalPrestationReglagesPauses.map(e => ({ ...e }));

  clearFieldErrors(['pr-client']);
  if (!client) {
    markFieldInvalid('pr-client', 'Ce champ est obligatoire.');
    showToast('Merci de compléter les champs obligatoires en surbrillance', 'error');
    document.getElementById('pr-client').focus();
    return;
  }

  // Renommer déplace TOUTES les prestations de l'ancienne entité vers la nouvelle — recherchées
  // par leurs valeurs d'origine (pr-original-*), pas par les champs qui viennent d'être modifiés.
  prestationsForEntity(originalClient, originalClientService).forEach(p => {
    p.client        = client;
    p.clientService  = clientService || undefined;
    p.nature         = nature;
    p.limiteUOAn     = limiteUOAn;
    p.commercialId   = commercialId;
    // Ne réécrit que les pauses communes : les pauses individuelles de chaque consultant restent
    const kept = (p.missionEvents || []).filter(e => e.type !== 'pause' || e.scope === 'consultant');
    p.missionEvents = [...kept, ...pauses.map(e => ({ ...e }))].sort((a, b) => a.date.localeCompare(b.date));
  });
  save();
  closeModal('prestation-reglages-overlay');
  // Revenir sur la NOUVELLE entité (l'ancienne n'a plus de prestations si elle a été renommée).
  suiviDemandeReturnEntity = { client, clientService };
  returnToSuiviDemande();
  showToast('Réglages de la prestation enregistrés', 'success');
}

// ─── SUIVRE LA DEMANDE — fusion Prestation/Opportunité en overlay plein écran ─────────────
// 2 modes, décidés par openSuiviDemande() selon qu'une prestation existe déjà pour l'entité :
// - Mode GROUPÉ (prest résolu) : refonte macro+micro du 2026-10-12 (voir decisions/
//   vue-prestation-macro-micro/) — toujours en lecture seule à l'affichage, construite depuis
//   S.prestations directement pour TOUTES les prestations de l'entité (client+clientService).
//   Jamais d'embedding de formulaire (impossible pour N consultants à la fois) : "Modifier" sur
//   un consultant ou "Réglages de la prestation" ferment cette vue et ouvrent une modale
//   standalone, qui y revient automatiquement en sortie (returnToSuiviDemande()).
// - Mode OPPORTUNITÉ (prest non résolu, opportunité pas encore gagnée, ou « Voir l'opportunité
//   d'origine ») : écran de suivi en 2 colonnes, en lecture (renderOppFollow(), refonte du
//   2026-12-10, decisions/refonte-modale-opportunite/). Plus de formulaire embarqué.
let suiviDemandeGroupEntity = null; // {client, clientService} | null — entité affichée en mode groupé

function openSuiviDemande(prest, opp) {
  // Capturé avant tout appel à openPrestModal()/openOpportuniteModal() : ces 2 fonctions
  // (et openModalA11y() qu'elles appellent) réécrivent modalTrigger avec le focus interne à
  // leur propre modale, pas avec le vrai déclencheur de "Suivre la demande" — restauré en fin
  // de fonction pour que le focus revienne au bon endroit à la fermeture.
  const trigger = document.activeElement;
  if (prest && !opp && prest.opportuniteId) {
    opp = S.opportunites.find(o => o.id === prest.opportuniteId);
  }
  if (opp && !prest) {
    const wonCand = S.candidatures.find(c =>
      c.opportuniteId === opp.id && c.status === 'gagnee' && c.prestationId);
    // wonCand.prestationId peut pointer vers une prestation supprimée entre-temps (via une
    // ancienne donnée) — find() défensif, dégrade proprement (traité comme non gagnée).
    if (wonCand) prest = S.prestations.find(p => p.id === wonCand.prestationId) || null;
  }

  if (prest) { openSuiviDemandeGroup(prest, trigger); return; }
  openSuiviDemandeLegacy(opp, trigger);
}

// Mode opportunité. Extrait à part (plutôt que resté en ligne dans openSuiviDemande()) pour
// pouvoir être appelé directement sur une opportunité déjà gagnée — ex: bouton "Voir
// l'opportunité d'origine" depuis le mode groupé — sans passer par la résolution opp→prest
// ci-dessus, qui renverrait sinon systématiquement vers le mode groupé.
function openSuiviDemandeLegacy(opp, trigger) {
  trigger = trigger || document.activeElement;
  document.getElementById('prest-overlay').classList.remove('open');
  document.getElementById('opportunite-overlay').classList.remove('open');

  // Tout le contenu du mode groupé est masqué : l'écran opportunité est autonome (#sd-opp-follow)
  ['sd-entity-header', 'sd-charts', 'sd-entity-actions', 'sd-staffing-section',
   'sd-kpis-title', 'sd-kpis', 'sd-timeline-title', 'sd-timeline']
    .forEach(id => { document.getElementById(id).style.display = 'none'; });
  document.getElementById('sd-opp-links').innerHTML = '';

  suiviDemandePrest = null;
  suiviDemandeOpp   = opp || null;
  suiviDemandeGroupEntity = null;
  oppFollowForm = null;
  document.getElementById('sd-prest-follow').hidden = true;
  document.getElementById('sd-opp-follow').hidden = false;
  renderOppFollow();
  // Seul « Fermer » : chaque action du suivi est déjà enregistrée, rien à valider en bas
  setSuiviDemandeFooterMode('group');

  // Largeur élargie (2 colonnes), sans plein écran — réservé au mode groupé
  const box = document.getElementById('suivi-demande-box');
  box.classList.remove('overlay-fullscreen');
  box.classList.add('sd-opp-mode');
  document.getElementById('suivi-demande-overlay').classList.add('open');
  openModalA11y('suivi-demande-overlay');
  modalTrigger = trigger;
}

function setSuiviDemandeFooterMode(mode) {
  const isGroup = mode === 'group';
  document.getElementById('sd-btn-cancel').style.display = isGroup ? 'none' : '';
  document.getElementById('sd-btn-save').style.display   = isGroup ? 'none' : '';
  document.getElementById('sd-btn-close').style.display  = isGroup ? '' : 'none';
}

// ─── Mode groupé ────────────────────────────────────────────────────────────
function openSuiviDemandeGroup(prest, trigger) {
  const prests = prestationsForEntity(prest.client, prest.clientService);
  suiviDemandeGroupEntity = { client: prest.client, clientService: prest.clientService };
  suiviDemandePrest = null;
  suiviDemandeOpp   = null;

  // Gabarit commun avec le suivi d'opportunité (refonte 2026-12-10) : en-tête + « La prestation » +
  // une carte par consultant (#sd-prest-follow, renderPrestFollow()) ; l'ancien en-tête, le
  // tableau des consultants et les liens d'opportunité sont remplacés. Indicateurs, graphiques et
  // chronologie restent dessous, inchangés.
  ['sd-entity-header', 'sd-entity-actions', 'sd-staffing-section']
    .forEach(id => { document.getElementById(id).style.display = 'none'; });
  document.getElementById('sd-opp-links').innerHTML = '';
  ['sd-kpis-title', 'sd-kpis', 'sd-charts', 'sd-timeline-title', 'sd-timeline']
    .forEach(id => { document.getElementById(id).style.display = ''; });
  document.getElementById('sd-kpis-title').textContent = 'Indicateurs de la prestation';
  // Le journal (dans #sd-timeline) porte son propre titre et ses filtres
  document.getElementById('sd-timeline-title').style.display = 'none';
  document.getElementById('sd-opp-follow').hidden = true;
  document.getElementById('sd-prest-follow').hidden = false;
  prestFollowForm = null;

  refreshPrestFollow();
  setSuiviDemandeFooterMode('group');

  // Même largeur que le suivi d'opportunité (plus de plein écran) : les deux suivis se ressemblent
  document.getElementById('suivi-demande-box').classList.remove('overlay-fullscreen');
  document.getElementById('suivi-demande-box').classList.add('sd-opp-mode');
  document.getElementById('suivi-demande-overlay').classList.add('open');
  openModalA11y('suivi-demande-overlay');
  modalTrigger = trigger;
}

function openReglagesFromSuiviDemande() {
  if (!suiviDemandeGroupEntity) return;
  const { client, clientService } = suiviDemandeGroupEntity;
  suiviDemandeReturnEntity = { client, clientService };
  closeModal('suivi-demande-overlay');
  openPrestationReglagesModal(client, clientService);
}

function editConsultantFromSuiviDemande(prestId) {
  const p = S.prestations.find(x => x.id === prestId);
  if (!p) return;
  suiviDemandeReturnEntity = { client: p.client, clientService: p.clientService };
  closeModal('suivi-demande-overlay');
  openPrestModal(p);
}

// "Voir les candidatures" depuis le mode groupé — un seul bouton après la frise chronologique
// (pas un par consultant, voir renderSuiviDemandeGroupOppLinks()), ouvre la section Candidatures
// de l'opportunité (ajout/modification/suppression de tous les candidats en un seul endroit).
// Contrairement à editConsultantFromSuiviDemande() ci-dessus, pas besoin de fermer
// "suivi-demande-overlay" : openSuiviDemandeLegacy() réutilise le même overlay, juste basculé en
// mode legacy. Toujours appelée depuis le mode groupé actuellement affiché (suiviDemandeGroupEntity)
// — suiviDemandeReturnEntity reste posé pour que cancelSuiviDemande()/saveSuiviDemande() y
// reviennent en sortant.
function viewOriginOpportunite(oppId) {
  const opp = S.opportunites.find(o => o.id === oppId);
  if (!opp || !suiviDemandeGroupEntity) return;
  suiviDemandeReturnEntity = suiviDemandeGroupEntity;
  openSuiviDemandeLegacy(opp);
}

// Un bouton par opportunité distincte parmi les prestations de l'entité (dédupliqué) — dans le
// cas courant (1 seule opportunité à l'origine de toute l'entité), ça donne naturellement 1 seul
// bouton. Rien si aucune prestation n'a d'opportuniteId (créées directement).
function renderSuiviDemandeGroupOppLinks(prests) {
  const el = document.getElementById('sd-opp-links');
  const oppIds = [...new Set(prests.map(p => p.opportuniteId).filter(Boolean))];
  el.innerHTML = oppIds.map(id => {
    const opp = S.opportunites.find(o => o.id === id);
    if (!opp) return '';
    return `<button class="btn-primary" onclick="viewOriginOpportunite('${id}')">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
      Voir l'opportunité
    </button>`;
  }).join(' ');
}

// CA "à vie" d'une prestation, plafonné à une date donnée — base commune à caAccumuleADate()
// (plafond = aujourd'hui) et aux points du graphique CA (plafond = fin de chaque mois affiché).
// Nature-aware comme periodData() : mission réduite par pauses/absences, forfait proratisé
// (jamais réduit par une pause/absence, juste étalé dans le temps), projet interne = 0.
function caAtDate(p, asOfDate) {
  const nature = p.nature || 'mission';
  if (nature === 'projet_interne') return 0;
  const start = new Date(p.startDate + 'T00:00:00');
  const realEnd = new Date(effectiveEnd(p) + 'T00:00:00');
  const cap = asOfDate < realEnd ? asOfDate : realEnd;
  if (cap < start) return 0;
  if (nature === 'forfait') {
    const totalWD = workingDays(start, realEnd);
    const elapsedWD = workingDays(start, cap);
    return totalWD > 0 ? (p.prixForfait || 0) * (elapsedWD / totalWD) : 0;
  }
  const wDays = workingDays(start, cap);
  const consultant = S.consultants.find(c => c.id === p.consultantId);
  return currentTjm(p) * wDays * (1 - unavailableFraction(p, consultant, start, cap)) * (p.fte||5)/5;
}
function caAccumuleADate(p) {
  return caAtDate(p, new Date(todayStr() + 'T00:00:00'));
}

// CA "max attendu" — même principe que caAtDate() mais sur les valeurs INITIALES (p.tjm, pas
// currentTjm() ; p.endDate prévue initialement, pas effectiveEnd()) : un repère figé, jamais
// réduit par une pause/absence, jamais recalculé après la signature. caMaxAttendu() = la valeur
// finale (asOfDate = la fin initiale elle-même) ; caMaxAtDate() sert aux points du graphique.
function caMaxAtDate(p, asOfDate) {
  const nature = p.nature || 'mission';
  if (nature === 'projet_interne') return 0;
  const start = new Date(p.startDate + 'T00:00:00');
  const initialEnd = new Date(p.endDate + 'T00:00:00');
  const cap = asOfDate < initialEnd ? asOfDate : initialEnd;
  if (cap < start) return 0;
  if (nature === 'forfait') {
    const totalWD = workingDays(start, initialEnd);
    const elapsedWD = workingDays(start, cap);
    return totalWD > 0 ? (p.prixForfait || 0) * (elapsedWD / totalWD) : 0;
  }
  const wDays = workingDays(start, cap);
  return (p.tjm || 0) * wDays * (p.fte||5)/5;
}
function caMaxAttendu(p) {
  return caMaxAtDate(p, new Date(p.endDate + 'T00:00:00'));
}

// Délai de réponse client (KPI, INDICATEURS.md) : le temps que prend le client à chaque étape, en
// jours calendaires, moyenne sur les candidatures données. Seules des dates réellement saisies
// comptent ; un cas sans date est exclu (n = nombre de cas mesurés).
function clientDelais(cands) {
  const reponse = [], decision = [], demarrage = [];
  cands.forEach(c => {
    const firstPush = (c.bookPushes || []).map(p => p.date).sort()[0];
    const souts = (c.soutenances || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    // Envoi → réponse : 1er envoi du candidat → demande de 1re soutenance, ou refus sans soutenance
    const answer = souts.length ? souts[0].requestedAt : c.refusedAt;
    if (firstPush && answer && answer >= firstPush) reponse.push(daysBetweenStr(firstPush, answer));
    souts.forEach(s => { if (s.decidedAt && s.resultat !== 'en_attente') decision.push(daysBetweenStr(s.date, s.decidedAt)); });
    const prest = c.status === 'gagnee' && c.prestationId ? S.prestations.find(p => p.id === c.prestationId) : null;
    const validee = souts.filter(s => s.resultat === 'validee' && s.decidedAt).pop();
    if (prest && validee && prest.startDate >= validee.decidedAt) demarrage.push(daysBetweenStr(validee.decidedAt, prest.startDate));
  });
  const avg = arr => ({ avg: arr.length ? Math.round(arr.reduce((s, v) => s + v, 0) / arr.length) : null, n: arr.length });
  return { reponse: avg(reponse), decision: avg(decision), demarrage: avg(demarrage) };
}

// Carte « Réactivité » (SLA) d'une opportunité : suivi d'opportunité, et suivi de prestation pour
// son opportunité d'origine. Seul le tout premier envoi compte (oppFirstPush()).
function oppReactiviteCard(opp, label, note = '') {
  const fp = oppFirstPush(opp);
  const body = fp.h !== null
    ? `<div class="stat-value">${fmtHeures(fp.h)}</div><div class="stat-sub">${slaTag(fp.h)}</div>`
    : !fp.any && opp.receivedAt && opp.status === 'ouvert'
      ? `<div class="stat-value">—</div><div class="stat-sub">${slaPendingTag(opp)}</div>`
      : `<div class="stat-value">—</div><div class="stat-sub">${!opp.receivedAt ? 'Heure de réception non renseignée' : fp.any ? 'Heure d\'envoi manquante' : 'Aucun envoi'}</div>`;
  return `
    <div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">${label}</span><span class="ind-tag ind-sla">SLA</span></div>
      ${body}${note ? `<div class="stat-sub">${note}</div>` : ''}
    </div>`;
}

// Carte « Délai de réponse client », identique dans les suivis, l'accueil et les statistiques
function clientDelaisCard(cands, label = 'Délai de réponse client') {
  const d = clientDelais(cands);
  const j = x => `${x.avg} j${x.n > 1 ? ` <span class="of-muted">(moy. sur ${x.n})</span>` : ''}`;
  const lines = [
    d.decision.avg !== null ? `Soutenance → décision : ${j(d.decision)}` : '',
    d.demarrage.avg !== null ? `Décision → démarrage : ${j(d.demarrage)}` : '',
  ].filter(Boolean);
  return `
    <div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">${label}</span><span class="ind-tag ind-kpi">KPI</span></div>
      <div class="stat-value">${d.reponse.avg !== null ? d.reponse.avg + ' j' : '—'}</div>
      <div class="stat-sub">${d.reponse.avg !== null ? `envoi → réponse${d.reponse.n > 1 ? `, moyenne sur ${d.reponse.n} candidats` : ''}` : 'envoi → réponse : pas encore de réponse datée'}</div>
      ${lines.map(l => `<div class="stat-sub">${l}</div>`).join('')}
    </div>`;
}

function renderSuiviDemandeGroupKpis(prests) {
  const el = document.getElementById('sd-kpis');
  // Retirés le 2026-12-10 car en doublon avec le reste du suivi (renderPrestFollow()) :
  // « Nature & statut » (nature → colonne « La prestation », statuts → en-tête), « Durée » (→ ligne
  // « Période », avec les jours restants) et « Staffing » (consultants → en-tête, limite d'UO →
  // colonne « La prestation »). Restent les vrais indicateurs.
  // Délai de réponse client : tous les candidats des opportunités d'origine, retenus ou non
  // Mêmes indicateurs que l'Accueil, limités à cette prestation (decisions/accueil-statistiques/)
  const origins = prestOriginOpps(prests);
  const originIds = origins.map(o => o.id);
  const cands = S.candidatures.filter(c => originIds.includes(c.opportuniteId));
  const caAccumule = prests.reduce((s,p) => s + caAccumuleADate(p), 0);
  const caMax      = prests.reduce((s,p) => s + caMaxAttendu(p), 0);
  const today = todayStr();
  const tag = fam => `<span class="ind-tag ind-${fam.toLowerCase()}">${fam}</span>`;

  // Réactivité : opportunité d'origine (la première mesurée s'il y en a plusieurs)
  const origin = origins.find(o => oppFirstPush(o).h !== null) || origins[0];
  const reactivite = origin
    ? oppReactiviteCard(origin, 'Réactivité', origins.length > 1 ? `opportunité « ${origin.titre || origin.client} »` : 'opportunité d\'origine')
    : `<div class="stat-card"><div class="stat-label-row"><span class="stat-label">Réactivité</span>${tag('SLA')}</div><div class="stat-value">—</div><div class="stat-sub">prestation créée sans opportunité</div></div>`;

  // Fins à 3 mois (SLA intercontrat) : missions en cours qui se terminent dans les 3 mois, avec
  // leur relais (même règle que l'étiquette de fin des cartes consultants, prestEndTag())
  const running = prests.filter(p => effectiveEnd(p) >= today);
  const soon = running.filter(p => daysBetweenStr(today, effectiveEnd(p)) <= INTERCONTRAT_HORIZON_J);
  const relais = p => S.prestations.some(q => q.consultantId === p.consultantId && q.id !== p.id && effectiveEnd(q) > effectiveEnd(p)) ? 'couvert'
    : S.candidatures.some(cd => cd.consultantId === p.consultantId && cd.status === 'en_attente') ? 'placement' : 'sans';
  const nSans = soon.filter(p => relais(p) === 'sans').length, nPlace = soon.filter(p => relais(p) === 'placement').length;
  const nextEnd = running.map(effectiveEnd).sort()[0];
  const finsSub = soon.length
    ? [nSans ? `${nSans} sans relais` : '', nPlace ? `${nPlace} en placement` : '', soon.length - nSans - nPlace ? `${soon.length - nSans - nPlace} relais assuré${soon.length - nSans - nPlace > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')
    : nextEnd ? `prochaine fin dans ${daysBetweenStr(today, nextEnd)} jours` : 'aucune mission en cours';

  // Renouvellement (XLA) : missions facturées arrivées à leur fin prévue, part prolongée
  const atTerm = prests.filter(p => (p.nature || 'mission') !== 'projet_interne' && p.endDate <= today);
  const nRenewed = atTerm.filter(p => (p.missionEvents || []).some(e => e.type === 'prolongation')).length;

  // Même grille que la bande « Indicateurs de l'opportunité » (.of-kpis-grid) : les deux suivis
  // se ressemblent
  el.innerHTML = `<div class="of-kpis-grid">
    ${reactivite}
    ${clientDelaisCard(cands)}
    <div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">CA</span>${tag('KPI')}</div>
      <div class="stat-value">${Math.round(caAccumule).toLocaleString('fr-FR')} €</div>
      <div class="stat-sub">réalisé, sur ${Math.round(caMax).toLocaleString('fr-FR')} € attendus</div>
    </div>
    <div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">Fins à 3 mois</span>${tag('SLA')}</div>
      <div class="stat-value">${soon.length}</div>
      <div class="stat-sub">${finsSub}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">Renouvellement</span>${tag('XLA')}</div>
      <div class="stat-value">${atTerm.length ? Math.round(nRenewed / atTerm.length * 100) + ' %' : '—'}</div>
      <div class="stat-sub">${atTerm.length ? `${nRenewed} prolongée${nRenewed > 1 ? 's' : ''} sur ${atTerm.length} mission${atTerm.length > 1 ? 's' : ''} arrivée${atTerm.length > 1 ? 's' : ''} à leur fin prévue` : 'aucune fin prévue atteinte pour l\'instant'}</div>
    </div>
  </div>`;
}

// Mois calendaires couvrant l'entité, de la date de début la plus ancienne à la date de fin
// INITIALE la plus tardive (l'horizon "prévisionnel" — une vraie prolongation déplacerait ce
// repère, volontairement laissé tel quel ici : le graphique montre l'écart, pas une cible mouvante).
function groupMonthBuckets(prests) {
  const minStart = prests.reduce((m,p) => (!m || p.startDate < m) ? p.startDate : m, null);
  const maxEnd   = prests.reduce((m,p) => (!m || p.endDate > m) ? p.endDate : m, null);
  const start = new Date(minStart + 'T00:00:00');
  const last  = new Date(maxEnd + 'T00:00:00');
  const months = [];
  let d = new Date(start.getFullYear(), start.getMonth(), 1);
  const lastMonth = new Date(last.getFullYear(), last.getMonth(), 1);
  while (d <= lastMonth) {
    months.push({ date: new Date(d), short: d.toLocaleDateString('fr-FR', {month:'short'}), label: d.toLocaleDateString('fr-FR', {month:'long', year:'numeric'}) });
    d = new Date(d.getFullYear(), d.getMonth()+1, 1);
  }
  return months;
}

function renderSuiviDemandeGroupCharts(prests) {
  const el = document.getElementById('sd-charts');
  const months = groupMonthBuckets(prests);
  const today = new Date(todayStr() + 'T00:00:00');
  const monthStart = d => new Date(d.getFullYear(), d.getMonth(), 1);
  const monthEnd   = d => new Date(d.getFullYear(), d.getMonth()+1, 0);
  // "Réel" plafonné à aujourd'hui pour le mois EN COURS (sinon ce mois n'affiche jamais rien
  // avant sa toute fin, cf. l'absence du 12-16 octobre non visible le 12 octobre) — null
  // seulement pour un mois qui n'a pas encore commencé.
  const reelAsOf = d => monthStart(d) > today ? null : (monthEnd(d) < today ? monthEnd(d) : today);

  const caPrevis = months.map(m => prests.reduce((s,p) => s + caMaxAtDate(p, monthEnd(m.date)), 0));
  const caReel   = months.map(m => {
    const asOf = reelAsOf(m.date);
    return asOf ? prests.reduce((s,p) => s + caAtDate(p, asOf), 0) : null;
  });

  const staffPrevis = months.map(m => prests.filter(p =>
    new Date(p.startDate+'T00:00:00') <= monthEnd(m.date) && new Date(p.endDate+'T00:00:00') >= monthEnd(m.date)
  ).length);
  // "Réel" : somme des taux d'activité journaliers (1 = journée pleine, 0,5 = demi-journée
  // d'absence, 0 = pause ou absence journée complète — pause et absence ne se cumulent jamais,
  // même règle de non-cumul que pour le CA, voir unavailableFraction()) plutôt qu'un décompte
  // entier de têtes : une demi-journée d'absence fait maintenant baisser la courbe de 0,5 au
  // lieu d'être invisible (le consultant restait compté comme présent) ou de faire disparaître
  // toute une personne.
  const staffReel = months.map(m => {
    const asOf = reelAsOf(m.date);
    if (!asOf) return null;
    const asOfStr = asOf.toISOString().slice(0,10);
    return prests.reduce((sum, p) => {
      if (!(new Date(p.startDate+'T00:00:00') <= asOf && new Date(effectiveEnd(p)+'T00:00:00') >= asOf)) return sum;
      const consultant = S.consultants.find(c => c.id === p.consultantId);
      const unavailable = Math.max(activePause(p, asOfStr) ? 1 : 0, absenceFraction(consultant, asOfStr));
      return sum + (1 - unavailable);
    }, 0);
  });

  // Même composant que les graphiques de l'Accueil (buildMultiLineChart()) : courbes à couleur,
  // pointillé et repère propres (palette --chart-* validée), légende qui donne les valeurs du mois
  // choisi (mois en cours par défaut, clic sur un mois de l'axe pour changer), courbes masquables,
  // valeur exacte au clic sur un point. État propre au suivi, remis à zéro à chaque ouverture.
  const curIdx = months.findIndex(m => m.date.getFullYear() === today.getFullYear() && m.date.getMonth() === today.getMonth());
  const focus = prestChartFocusIdx !== null && prestChartFocusIdx < months.length ? prestChartFocusIdx
    : curIdx >= 0 ? curIdx : (months[0]?.date > today ? 0 : months.length - 1);
  const rerender = () => renderSuiviDemandeGroupCharts(prestFollowPrests());
  const opts = { hidden: prestChartHidden, onFocus: i => { prestChartFocusIdx = i; rerender(); }, onToggle: rerender };
  const fmtEtp = v => v.toFixed(1).replace('.', ',').replace(',0', '') + (v >= 2 ? ' consultants' : ' consultant');

  // État au mois en cours, à côté du titre (même place que l'état CA / marge de l'Accueil)
  const fmtEur = v => Math.round(v).toLocaleString('fr-FR') + ' €';
  const caNow = curIdx >= 0 && caReel[curIdx] !== null ? `${fmtEur(caReel[curIdx])} réalisés sur ${fmtEur(caPrevis[curIdx])} attendus à date` : '';
  const staffNow = curIdx >= 0 && staffReel[curIdx] !== null ? `aujourd'hui : ${fmtEtp(staffReel[curIdx])} sur ${staffPrevis[curIdx]} prévu${staffPrevis[curIdx] > 1 ? 's' : ''}` : '';

  el.innerHTML = `<div class="ca-marge-charts-grid">
    <div class="chart-container">
      <div class="chart-title ca-marge-chart-title sd-chart-head"><span>CA attendu et réalisé</span>${caNow ? `<span class="sd-chart-now">${caNow}</span>` : ''}</div>
      <div id="sd-chart-ca"></div>
    </div>
    <div class="chart-container">
      <div class="chart-title ca-marge-chart-title sd-chart-head"><span>Staffing prévu et réel</span>${staffNow ? `<span class="sd-chart-now">${staffNow}</span>` : ''}</div>
      <div id="sd-chart-staffing"></div>
    </div>
  </div>`;

  document.getElementById('sd-chart-ca').appendChild(buildMultiLineChart(months, [
    { label: 'CA attendu', values: caPrevis, color: 'var(--chart-ca-total)', dash: '9,3,2,3', shape: 'triangle' },
    { label: 'CA réalisé', values: caReel, color: 'var(--chart-ca-confirme)', dash: '0', shape: 'diamond' },
  ], focus, null, opts));
  document.getElementById('sd-chart-staffing').appendChild(buildMultiLineChart(months, [
    { label: 'Staffing prévu', values: staffPrevis, color: 'var(--chart-ca-total)', dash: '9,3,2,3', shape: 'triangle' },
    { label: 'Staffing réel', values: staffReel, color: 'var(--chart-marge)', dash: '0', shape: 'circle' },
  ], focus, null, { ...opts, fmt: fmtEtp, fmtAxis: v => v.toFixed(1).replace('.', ',').replace(',0', '') }));
}
// Graphiques du suivi de prestation : mois choisi et courbes masquées (voir closeSuiviDemande())
let prestChartFocusIdx = null;
const prestChartHidden = new Set();

// Table dédiée (pas buildUnifiedTableHtml() de la Vue liste — colonnes différentes demandées
// ici : pas de rappel d'entité par ligne déjà en en-tête de page) mais même famille visuelle
// (mêmes classes .status-pill/.prest-type-label/.prest-* réutilisées, voir buildStaffingTableHtml()
// et styles/organisms/list.css). Construite depuis prestationToRow() (comme la Vue liste) pour ne
// pas dupliquer son calcul de statut/TJM/dates/restant, avec juste clientService neutralisé (déjà
// affiché dans l'en-tête de la page).
function renderSuiviDemandeGroupStaffing(prests) {
  const rows = prests.map(p => ({
    ...prestationToRow({ ...p, clientService: undefined }, 'clients'),
    onClick: `editConsultantFromSuiviDemande('${p.id}')`,
  }));
  document.getElementById('sd-staffing-list').innerHTML = buildStaffingTableHtml(rows);
}

// Statut · Type · Profil · Consultant · Dates · Restant · TJM · Occupation · [Modifier] — même
// ordre que la Vue liste (buildUnifiedTableHtml(), 2026-10-15). Grille CSS dédiée (.sd-staffing-row),
// pas .prest-row (celle de la Vue liste, à 9 colonnes différentes) — pour ne jamais risquer de la
// régresser.
function buildStaffingTableHtml(items) {
  if (!items.length) return '';
  const header = `<div class="sd-staffing-header-row"><span>Statut</span><span>Type</span><span>Profil</span><span>Consultant</span><span>Dates</span><span style="text-align:center">Restant</span><span style="text-align:right">TJM</span><span style="text-align:right">Occupation</span><span></span></div>`;
  const rows = items.slice().sort((a,b) => b.sortDate.localeCompare(a.sortDate)).map(it => `
    <div class="sd-staffing-row">
      <span class="status-pill ${it.statusClass}">${it.statusLabel}</span>
      <div class="prest-type"><span class="prest-type-label ${it.typeClass}">${it.typeLabel}</span></div>
      <div class="prest-profil${it.profilLine?'':' prest-profil-empty'}">${it.profilLine||'<span style="color:var(--text-muted)">—</span>'}</div>
      <div class="prest-client">${it.clientLine}<small>${it.subLine||''}</small></div>
      <div class="prest-dates">${it.dateLine}</div>
      <div class="prest-restant">${it.restantLine}</div>
      <div class="prest-tjm">${it.valueLine}</div>
      <div class="prest-activite">${it.activiteLine}</div>
      <button class="btn-icon prest-edit" onclick="${it.onClick}" title="Modifier" aria-label="Modifier — ${it.whoLabel}">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      </button>
    </div>`).join('');
  return header + rows;
}

// Mêmes points que buildMissionTimelinePoints() (démarrage → événements de mission → fin), mais
// depuis les champs stockés de la prestation plutôt que d'un formulaire ouvert (cette vue n'en
// embarque jamais). Pauses ET absences individuelles n'y figurent plus point par point (retiré le
// 2026-10-17) : sur une mission longue de plusieurs années, ~3 pauses/an rendent la frise
// illisible (une dizaine de points quasi identiques noient démarrage/prolongations/fin) — elles
// sont désormais résumées en repères cumulés attachés à l'en-tête de ligne, voir
// pauseDaysTotal()/absenceDaysTotal() et renderSuiviDemandeGroupTimeline().
function buildPrestationTimelinePoints(p) {
  const points = [];
  if (p.startDate) points.push({ type: 'demarrage', date: p.startDate, label: 'Démarrage', color: 'var(--accent)' });
  (p.missionEvents || []).filter(e => e.type !== 'pause').forEach(e => points.push({
    type: e.type, date: e.date, label: MISSION_EVENT_LABELS[e.type] || e.type,
    color: e.type === 'prolongation' ? 'var(--orange)' : 'var(--red)',
  }));
  const effEnd = effectiveEnd(p);
  points.push(effEnd
    ? { type: 'fin', date: effEnd, label: 'Date de fin', color: 'var(--text-dim)' }
    : { type: 'fin-indefinie', date: null, label: 'Sortie indéfinie', color: 'var(--text-muted)', undated: true });
  return points.sort((a,b) => (a.date||'9999').localeCompare(b.date||'9999'));
}

// Jours calendaires cumulés de pause (missionEvents type 'pause'), sur la seule fenêtre de cette
// prestation (une pause propagée à toute l'entité ne compte pour un consultant que si sa propre
// présence recouvre cette fenêtre — ex: un consultant arrivé après coup n'est pas concerné).
// Durée simple en jours calendaires, pas une fraction de jours ouvrés (contrairement à
// unavailableFraction(), pensée pour le CA) : ici on répond à "combien de jours cumulés", pas
// "quelle part de la facturation ça a mangé". Une pause encore en cours (pas de resumeDate) compte
// jusqu'à aujourd'hui.
function pauseDaysTotal(p) {
  const today = todayStr();
  const pEnd = effectiveEnd(p) || today;
  return (p.missionEvents || [])
    .filter(e => e.type === 'pause' && e.date >= p.startDate && e.date <= pEnd)
    .reduce((sum, e) => {
      const end = e.resumeDate || today;
      return sum + Math.max(0, Math.round((new Date(end+'T00:00:00') - new Date(e.date+'T00:00:00')) / 86400000));
    }, 0);
}

// Jours calendaires cumulés d'absence individuelle du consultant, sur la seule fenêtre de cette
// prestation (les absences d'une autre mission du même consultant ne comptent pas ici — même
// principe de fenêtre que pauseDaysTotal()). Une demi-journée (a.period défini) compte 0,5 j.
function absenceDaysTotal(p, consultant) {
  if (!consultant?.absences?.length) return 0;
  const pStart = p.startDate, pEnd = effectiveEnd(p) || todayStr();
  return consultant.absences.reduce((sum, a) => {
    if (a.endDate < pStart || a.startDate > pEnd) return sum;
    if (a.period) return sum + 0.5;
    return sum + Math.round((new Date(a.endDate+'T00:00:00') - new Date(a.startDate+'T00:00:00')) / 86400000) + 1;
  }, 0);
}

// "24" ou "9.5", jamais "9.0" — cohérent avec la convention taux d'occupation (0,25/0,5/0,75/1)
// déjà utilisée ailleurs dans l'outil pour une demi-journée.
function fmtDaysCount(n) {
  return n % 1 === 0 ? String(n) : n.toFixed(1);
}

// Une ligne par consultant staffé (gagné) + une ligne par candidature non retenue issue d'une
// opportunité ayant mené à une des prestations de l'entité (le pipeline, pas seulement les
// gagnants — demandé explicitement pour cette frise). Les non-retenus sont toujours affichés
// APRÈS tous les consultants staffés (2026-10-18) — ils ne sont pas déterminants pour le suivi de
// la prestation elle-même, mélanger les deux par simple date (comme avant) pouvait faire remonter
// un candidat perdu ancien avant un consultant staffé plus récent. Tri par date à l'intérieur de
// chaque groupe, pas entre les deux groupes.
function renderSuiviDemandeGroupTimeline(prests) {
  const el = document.getElementById('sd-timeline');
  const staffedLanes = [];
  const perduLanes = [];

  prests.forEach(p => {
    const c = S.consultants.find(x => x.id === p.consultantId);
    const pauseDays    = pauseDaysTotal(p);
    const absenceDays  = absenceDaysTotal(p, c);
    const chips = [
      pauseDays   > 0 ? `<span class="summary-chip summary-chip-client">Pause client · ${fmtDaysCount(pauseDays)} j cumulés</span>` : '',
      absenceDays > 0 ? `<span class="summary-chip summary-chip-consultant">Absence consultant · ${fmtDaysCount(absenceDays)} j cumulés</span>` : '',
    ].filter(Boolean).join('');
    const header = `<span class="sd-tl-lane-name">${c ? c.name : 'Consultant supprimé'}</span>`
      + (chips ? `<span class="sd-tl-lane-chips" style="margin-left:auto">${chips}</span>` : '');
    // won:false (pas de pleine largeur) — connecteurs à largeur fixe plutôt qu'étirés sur toute la
    // largeur de la modale, pour une frise plus compacte (2026-10-18, retour utilisateur : la
    // pleine largeur éloignait les points les uns des autres sans raison).
    staffedLanes.push({ html: renderTimelineLane(buildPrestationTimelinePoints(p), header, false), firstDate: p.startDate });
  });

  const oppIds = new Set(prests.map(p => p.opportuniteId).filter(Boolean));
  S.candidatures.filter(c => oppIds.has(c.opportuniteId) && c.status === 'perdue').forEach(cand => {
    const c = S.consultants.find(x => x.id === cand.consultantId);
    const pushPts = (cand.bookPushes || []).map(x => ({ type: 'push', date: x.date, label: 'Push', color: 'var(--blue)' }));
    const soutPts = (cand.soutenances || []).map(s => ({
      type: 'soutenance', date: s.date, label: 'Soutenance',
      color: s.resultat === 'validee' ? 'var(--green)' : s.resultat === 'refusee' ? 'var(--red)' : 'var(--blue)',
    }));
    const points = [...pushPts, ...soutPts].sort((a,b) => a.date.localeCompare(b.date));
    points.push({ type: 'reponse', date: points.length ? points[points.length-1].date : todayStr(), label: 'Non retenu', color: 'var(--red)' });
    const header = `<span class="sd-tl-lane-name" style="color:var(--text-muted)">${c ? c.name : 'Candidat'} (non retenu)</span>`;
    perduLanes.push({ html: renderTimelineLane(points, header, false), firstDate: points[0]?.date || '9999' });
  });

  staffedLanes.sort((a,b) => a.firstDate.localeCompare(b.firstDate));
  perduLanes.sort((a,b) => a.firstDate.localeCompare(b.firstDate));
  // .sd-timeline-lanes manquait ici (seul le mode legacy l'avait) : sans ce conteneur, le gap
  // entre lignes (.sd-timeline-lanes{gap:1rem}) ne s'appliquait à rien — les lignes se touchaient
  // malgré la règle CSS, corrigé le 2026-10-19.
  el.innerHTML = `<div class="sd-timeline-lanes">${[...staffedLanes, ...perduLanes].map(l => l.html).join('')}</div>`;
}

// Appelée sur tous les chemins de sortie (Fermer, Échap, clic hors modale, Supprimer, Gagnée,
// Modifier le besoin). Plus aucune modale n'est embarquée : rien à restituer.
function closeSuiviDemande() {
  suiviDemandePrest = null;
  suiviDemandeOpp   = null;
  oppFollowForm     = null;
  prestFollowForm   = null;
  journalFilter     = 'all';
  prestChartFocusIdx = null;
  prestChartHidden.clear();
  closeModal('suivi-demande-overlay');
}

// suiviDemandePrest est toujours null en mode groupé (jamais de formulaire Prestation embarqué,
// voir le mode groupé plus haut) : ces 2 fonctions ne font donc quelque chose qu'en mode legacy
// — en mode groupé, les boutons Annuler/Enregistrer sont de toute façon masqués
// (setSuiviDemandeFooterMode()), seul "Fermer" (closeSuiviDemande() direct) est visible.
// returnToSuiviDemande() : no-op sauf si on vient de "Voir l'opportunité d'origine" depuis le
// mode groupé (viewOriginOpportunite()) — y revient alors automatiquement, pour la continuité
// Modifier/Réglages/Voir l'opportunité partout pareil.
function cancelSuiviDemande() {
  // Le suivi d'opportunité enregistre chaque action immédiatement : seul un formulaire
  // Prestation embarqué (cas historique, plus utilisé) pourrait porter une saisie en attente.
  const prestDirty = suiviDemandePrest && prestFormState() !== prestModalSnapshot;
  if (prestDirty && !confirm('Des modifications non enregistrées seront perdues. Annuler quand même ?')) return;
  closeSuiviDemande();
  returnToSuiviDemande();
}

function saveSuiviDemande() {
  if (suiviDemandePrest && commitPrestationFromForm() === null) return;
  closeSuiviDemande();
  render();
  returnToSuiviDemande();
  showToast('Demande enregistrée', 'success');
}

// [d1, d2) en jours ouvrés (lundi-vendredi uniquement, pas de jours fériés — même niveau de
// précision que le reste de l'app, qui ne les modélise pas non plus).
function businessDaysBetween(d1, d2) {
  if (!d1 || !d2 || d2 <= d1) return 0;
  let n = 0;
  for (let d = new Date(d1 + 'T00:00:00'); d < new Date(d2 + 'T00:00:00'); d.setDate(d.getDate() + 1)) {
    const day = d.getDay();
    if (day !== 0 && day !== 6) n++;
  }
  return n;
}

// Découpe la mission en segments atomiques : une rupture à chaque changement de TJM/taux
// d'occupation (modalRevisions) ET à chaque révision de coût complet du consultant
// (consultant.coutCompletRevisions) — les 2 listes de dates sont fusionnées, pas seulement
// celle du TJM. Avant ce découpage, une révision de coût tombant au milieu d'un segment TJM
// n'était prise en compte qu'au segment TJM suivant, pas à sa vraie date (bug corrigé le
// 2026-09-16). Réutilisée par computeMissionCaExact() et computeMissionCaSparklineData().
function buildMissionCaAtomicSegments() {
  const startDate = document.getElementById('f-start').value;
  if (!startDate) return null;
  const endEvts = modalMissionEvents.filter(e => e.type === 'prolongation' || e.type === 'sortie_anticipee');
  const effEnd  = endEvts.length ? endEvts[endEvts.length - 1].date : document.getElementById('f-end').value;
  const consultant = S.consultants.find(c => c.id === document.getElementById('f-cons').value);

  const baseTjm = parseFloat(document.getElementById('f-tjm').value) || undefined;
  const baseFte = parseInt(document.getElementById('f-fte').value) || undefined;
  const tariffRows = [{ date: startDate, tjm: baseTjm, fte: baseFte }, ...modalRevisions]
    .slice().sort((a, b) => a.date.localeCompare(b.date));

  const coutDates = consultant ? (consultant.coutCompletRevisions || []).map(r => r.date).filter(d => d >= startDate) : [];
  const breakDates = Array.from(new Set([startDate, ...tariffRows.map(r => r.date), ...coutDates])).sort();

  let curTjm = baseTjm, curFte = baseFte;
  const segments = [];
  for (let i = 0; i < breakDates.length; i++) {
    const segStart = breakDates[i];
    tariffRows.filter(r => r.date === segStart).forEach(r => {
      if (r.tjm !== undefined) curTjm = r.tjm;
      if (r.fte !== undefined) curFte = r.fte;
    });
    const segEnd  = i + 1 < breakDates.length ? breakDates[i + 1] : (effEnd || todayStr());
    const curCout = consultant ? currentCoutComplet(consultant, segStart) : 0;
    segments.push({ start: segStart, end: segEnd, tjm: curTjm, fte: curFte, cout: curCout });
  }
  return { segments, effEnd, startDate, consultant };
}

// Somme CA/coût sur les segments atomiques jusqu'à une date, en retirant les jours de pause —
// même logique que l'ancien computeUpTo() interne de computeMissionCaExact(), mais itère les
// segments déjà découpés par buildMissionCaAtomicSegments() plutôt que les seules révisions TJM.
function sumMissionCaSegments(segData, uptoDate) {
  if (!uptoDate) return { ca: 0, cout: 0 };
  const { segments, effEnd } = segData;
  const pauses = modalMissionEvents.filter(e => e.type === 'pause')
    .map(e => ({ start: e.date, end: e.resumeDate || effEnd || todayStr() }));
  let ca = 0, cout = 0;
  for (const seg of segments) {
    if (seg.start >= uptoDate) break;
    const clippedEnd = seg.end > uptoDate ? uptoDate : seg.end;

    let workStart = seg.start;
    let segBizDays = 0;
    const segPauses = pauses.filter(p => p.start < clippedEnd && p.end > seg.start)
      .sort((a, b) => a.start.localeCompare(b.start));
    segPauses.forEach(p => {
      const pStart = p.start < seg.start ? seg.start : p.start;
      segBizDays += businessDaysBetween(workStart, pStart);
      workStart = p.end > clippedEnd ? clippedEnd : p.end;
    });
    segBizDays += businessDaysBetween(workStart, clippedEnd);

    ca   += (seg.tjm || 0) * segBizDays * (seg.fte || 5) / 5;
    cout += seg.cout        * segBizDays * (seg.fte || 5) / 5;
  }
  return { ca, cout };
}

// CA/marge exacts de la mission en cours d'édition — même signature/retour qu'avant, calcul
// interne désormais basé sur buildMissionCaAtomicSegments()/sumMissionCaSegments() (segmentation
// fine TJM + coût complet, pas d'approximation sur une période plate).
function computeMissionCaExact() {
  const segData = buildMissionCaAtomicSegments();
  if (!segData) return null;
  const today = todayStr();
  const realise = sumMissionCaSegments(segData, segData.effEnd && segData.effEnd < today ? segData.effEnd : today);
  const total   = segData.effEnd ? sumMissionCaSegments(segData, segData.effEnd) : null;
  return {
    caRealise: realise.ca,
    margePctRealise: realise.ca ? Math.round((realise.ca - realise.cout) / realise.ca * 100) : null,
    caPrevisionnel: total ? total.ca : null,
  };
}

// Points pour la sparkline CA/marge de la carte KPI "CA" : CA cumulé à chaque frontière de
// segment (ligne pleine), et taux de marge propre à chaque segment (ligne en paliers — saute à
// chaque révision de TJM/taux d'occupation OU de coût complet, pas une moyenne lissée).
function computeMissionCaSparklineData() {
  const segData = buildMissionCaAtomicSegments();
  if (!segData) return null;
  const horizon = segData.effEnd || todayStr();
  const relevantSegs = segData.segments.filter(s => s.start < horizon)
    .map(s => ({ ...s, end: s.end > horizon ? horizon : s.end }));
  if (!relevantSegs.length) return null;

  const boundaries = Array.from(new Set([...relevantSegs.map(s => s.start), horizon])).sort();
  const caPoints = boundaries.map(d => ({ date: d, caCum: sumMissionCaSegments(segData, d).ca }));
  const margeSteps = relevantSegs.map(s => ({
    start: s.start, end: s.end,
    marginPct: s.tjm ? Math.round((s.tjm - s.cout) / s.tjm * 100) : null,
  }));
  return { caPoints, margeSteps, startDate: segData.startDate, horizon };
}

// Sparkline CA (ligne pleine) + marge (ligne pointillée en var(--orange), comme l'ancienne masse
// salariale du graphique CA retiré le 2026-12-10) : pas de couleur inventée. Pas
// d'axe/légende/titre ("indicateur de pilotage, pas un compte-rendu") ; aria-hidden car les
// valeurs qu'elle illustre (CA réalisé, marge, prévisionnel) sont déjà en texte dans la carte.
function buildCaSparklineSvg(sparkData) {
  if (!sparkData) return '';
  const { caPoints, margeSteps, startDate, horizon } = sparkData;
  const W = 200, H = 24, PAD = 2;
  const t0 = new Date(startDate + 'T00:00:00').getTime();
  const t1 = new Date(horizon + 'T00:00:00').getTime();
  const span = Math.max(1, t1 - t0);
  const xPx = d => PAD + ((new Date(d + 'T00:00:00').getTime() - t0) / span) * (W - 2 * PAD);

  const caMax = Math.max(...caPoints.map(p => p.caCum), 1);
  const yCa = v => H - PAD - (v / caMax) * (H - 2 * PAD);
  const caPath = caPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPx(p.date).toFixed(1)} ${yCa(p.caCum).toFixed(1)}`).join(' ');

  const margeVals = margeSteps.map(s => s.marginPct).filter(v => v !== null);
  const mMin = margeVals.length ? Math.min(...margeVals, 0) : 0;
  const mMax = margeVals.length ? Math.max(...margeVals, 1) : 1;
  const yMarge = v => H - PAD - ((v - mMin) / ((mMax - mMin) || 1)) * (H - 2 * PAD);
  let margePath = '';
  margeSteps.forEach(s => {
    if (s.marginPct === null) return;
    const x1 = xPx(s.start), x2 = xPx(s.end), y = yMarge(s.marginPct);
    margePath += `${margePath ? ' L' : 'M'} ${x1.toFixed(1)} ${y.toFixed(1)} L ${x2.toFixed(1)} ${y.toFixed(1)}`;
  });

  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:${H}px;display:block" aria-hidden="true" focusable="false">
    <path d="${caPath}" fill="none" stroke="var(--green)" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="${margePath}" fill="none" stroke="var(--orange)" stroke-width="1.2" stroke-dasharray="2,2"/>
  </svg>`;
}

// Nombre de mois entiers entre 2 dates (jour du mois pas encore atteint = mois incomplet, pas
// arrondi au supérieur) et sa mise en forme "X mois" / "Y an(s)[, Z mois]" — carte KPI "Statut".
function monthsBetween(d1, d2) {
  const a = new Date(d1 + 'T00:00:00'), b = new Date(d2 + 'T00:00:00');
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) months--;
  return Math.max(0, months);
}
function formatDuration(months) {
  if (months < 12) return `${months} mois`;
  const years = Math.floor(months / 12), rem = months % 12;
  return rem === 0 ? `${years} an${years > 1 ? 's' : ''}` : `${years} an${years > 1 ? 's' : ''}, ${rem} mois`;
}
// Format JJ/MM/AAAA — uniquement pour la carte KPI "Statut" (demande explicite) ; fmtD() (format
// "12 mars 26") reste inchangée partout ailleurs, y compris dans la frise de "Suivre la demande".
function fmtDNum(d) {
  if (!d) return '—';
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y}`;
}

// Statut/date de fin/durée/jours restants "live" de la mission en cours d'édition — même
// logique que updateBadges() (statut calculé, pas stocké), mais sur les champs du formulaire
// plutôt que sur l'objet prest (qui peut être obsolète pendant l'édition). Carte KPI "Statut".
function computeSuiviDemandeStatus() {
  const startDate = document.getElementById('f-start').value;
  const endDate    = document.getElementById('f-end').value;
  const endEvts    = modalMissionEvents.filter(e => e.type === 'prolongation' || e.type === 'sortie_anticipee');
  const effEnd     = endEvts.length ? endEvts[endEvts.length - 1].date : endDate;
  const today      = todayStr();
  const pauseNow   = modalMissionEvents.find(e => e.type === 'pause' && e.date <= today && (!e.resumeDate || e.resumeDate > today));

  let statusKey = 'en_cours', label = 'En cours';
  if (pauseNow) { statusKey = 'en_pause'; label = 'En pause'; }
  else if (effEnd && effEnd < today) { statusKey = 'terminee'; label = 'Terminée'; }

  const totalMonths   = startDate && effEnd ? monthsBetween(startDate, effEnd) : null;
  const joursRestants = effEnd ? Math.round((new Date(effEnd + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000) : null;
  return { statusKey, label, effEnd, totalMonths, joursRestants };
}

// TJM/taux d'occupation courants — même calcul que updateBadges() (main.js), carte KPI "TJM".
function computeSuiviDemandeTjm() {
  const baseTjm = parseFloat(document.getElementById('f-tjm').value) || null;
  const baseFte = parseInt(document.getElementById('f-fte').value) || null;
  const tjmRevs = modalRevisions.filter(r => r.tjm !== undefined);
  const fteRevs = modalRevisions.filter(r => r.fte !== undefined);
  return {
    curTjm: tjmRevs.length ? tjmRevs[tjmRevs.length - 1].tjm : baseTjm,
    curFte: fteRevs.length ? fteRevs[fteRevs.length - 1].fte : baseFte,
  };
}

// Délai envoi (push) → soutenance (si elle a eu lieu) → démarrage (si il a eu lieu), calculé sur
// la candidature gagnée de l'opportunité. hasPrest indique si le démarrage réel (f-start) est
// disponible — sans prestation, seul le délai envoi→soutenance peut être calculé.
function computeDelaiReponse(hasPrest) {
  const cand = modalCandidatures.find(c => c.status === 'gagnee');
  if (!cand) return null;
  const pushes = (cand.bookPushes || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const soutenances = (cand.soutenances || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const firstPush = pushes.length ? pushes[0].date : null;
  const validees = soutenances.filter(s => s.resultat === 'validee');
  const retenue = validees.length ? validees[validees.length - 1] : (soutenances.length ? soutenances[soutenances.length - 1] : null);
  const demarrage = hasPrest ? (document.getElementById('f-start').value || null) : null;

  const diffJ = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
  return {
    delaiPushSoutenance:      (firstPush && retenue)   ? diffJ(firstPush, retenue.date) : null,
    delaiSoutenanceDemarrage: (retenue && demarrage)   ? diffJ(retenue.date, demarrage) : null,
    delaiPushDemarrageDirect: (!retenue && firstPush && demarrage) ? diffJ(firstPush, demarrage) : null,
  };
}

// 5 cartes (Statut, TJM, Profils engagés, Délai de réponse, CA) dans .stats-grid.sd-kpis-grid —
// largeurs inégales (styles/molecules/stat-card.css) plutôt que la grille fluide par défaut,
// pour qu'aucune ligne ne revienne jamais à la ligne au milieu d'une phrase. Statut/TJM/CA ne
// s'affichent que si `prest` existe ; Profils engagés/Délai de réponse que si `opp` existe.
function renderSuiviDemandeKpis(prest, opp) {
  const el = document.getElementById('sd-kpis');
  const cards = [];

  if (prest) {
    const st = computeSuiviDemandeStatus();
    const jr = st.joursRestants;
    // Une mission Terminée n'affiche pas de compte à rebours (ni "restants", ni "depuis") —
    // l'info est déjà portée par la pastille de statut elle-même.
    const jrHtml = (jr === null || st.statusKey === 'terminee') ? ''
      : `<div class="sd-kpi-jours-restants">${jr} jour${jr > 1 ? 's' : ''} restant${jr > 1 ? 's' : ''}</div>`;
    cards.push(`<div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">Statut</span></div>
      <div class="stat-value"><span class="status-pill pill-${st.statusKey}">${st.label}</span></div>
      <div class="stat-sub">Date de fin : ${fmtDNum(st.effEnd)}<br>Durée totale : ${st.totalMonths !== null ? formatDuration(st.totalMonths) : '—'}</div>
      ${jrHtml}
    </div>`);

    const tjm = computeSuiviDemandeTjm();
    cards.push(`<div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">TJM</span></div>
      <div class="stat-value" style="color:var(--accent)">${tjm.curTjm ? tjm.curTjm.toLocaleString('fr-FR') + ' €/j' : '—'}</div>
      <div class="stat-sub">Occupation : ${tjm.curFte || '—'}/5</div>
    </div>`);
  }

  // Toujours affichées, avec ou sans opportunité d'origine (y compris pour une prestation
  // terminée).
  {
    // "Profils engagés" = nombre de profils distincts qui sont, ont été, ou seront en
    // prestation pour cette demande — opportunité ou pas. prest.consultantId compte le profil
    // actuellement staffé (y compris sans opportunité d'origine, ex: prestation créée
    // directement) ; les candidatures avec un prestationId comptent tout autre profil déjà passé
    // en prestation via cette opportunité (ex: staffing en équipe, plusieurs prestations issues
    // de la même opportunité) — un Set évite de compter 2 fois le même consultant si les 2
    // sources se recoupent (cas normal : le gagnant de l'opportunité EST le consultant de prest).
    const staffedIds = new Set();
    if (prest) staffedIds.add(prest.consultantId);
    if (opp) modalCandidatures.filter(c => c.prestationId).forEach(c => staffedIds.add(c.consultantId));
    const engages = staffedIds.size;
    // Sous-info : toujours liée aux données de l'opportunité (pushs/soutenances), tous statuts
    // confondus — n'existe tout simplement pas sans opportunité (rien à additionner).
    const totalPushes = opp ? modalCandidatures.reduce((s, c) => s + (c.bookPushes || []).length, 0) : 0;
    const totalSout   = opp ? modalCandidatures.reduce((s, c) => s + (c.soutenances || []).length, 0) : 0;
    cards.push(`<div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">Profils engagés</span></div>
      <div class="stat-value">${engages} profil${engages > 1 ? 's' : ''}</div>
      ${opp ? `<div class="stat-sub">${totalPushes} push${totalPushes > 1 ? 's' : ''} CV/Book<br>${totalSout} soutenance${totalSout > 1 ? 's' : ''}</div>` : ''}
    </div>`);

    const delai = opp ? computeDelaiReponse(!!prest) : null;
    let total = null;
    const lines = [];
    if (delai) {
      if (delai.delaiPushDemarrageDirect !== null) total = delai.delaiPushDemarrageDirect;
      else if (prest && delai.delaiPushSoutenance !== null && delai.delaiSoutenanceDemarrage !== null) total = delai.delaiPushSoutenance + delai.delaiSoutenanceDemarrage;
      else if (!prest && delai.delaiPushSoutenance !== null) total = delai.delaiPushSoutenance;
      if (delai.delaiPushSoutenance !== null)      lines.push(`Envoi → soutenance : ${delai.delaiPushSoutenance} j`);
      if (delai.delaiSoutenanceDemarrage !== null) lines.push(`Soutenance → démarrage : ${delai.delaiSoutenanceDemarrage} j`);
    }
    if (!opp) lines.push('Créée directement, sans opportunité au préalable');
    cards.push(`<div class="stat-card">
      <div class="stat-label-row"><span class="stat-label">Délai de réponse</span></div>
      <div class="stat-value">${total !== null ? total + ' j' : '—'}</div>
      ${lines.map(l => `<div class="stat-sub">${l}</div>`).join('')}
    </div>`);
  }

  if (prest) {
    const ca = computeMissionCaExact();
    if (ca) {
      const spark = buildCaSparklineSvg(computeMissionCaSparklineData());
      cards.push(`<div class="stat-card">
        <div class="stat-label-row"><span class="stat-label">CA</span></div>
        <div class="stat-value">${Math.round(ca.caRealise).toLocaleString('fr-FR')} €</div>
        <div class="stat-sub">${ca.margePctRealise !== null ? `Marge : ${ca.margePctRealise}%` : ''}${ca.caPrevisionnel !== null ? `<br>CA prévisionnel : ${Math.round(ca.caPrevisionnel).toLocaleString('fr-FR')} €` : ''}</div>
        ${spark ? `<div class="sd-kpi-sparkline">${spark}</div>` : ''}
      </div>`);
    }
  }

  el.innerHTML = cards.length ? `<div class="stats-grid sd-kpis-grid">${cards.join('')}</div>` : '';
}

// Point neutre "Détection" (opp.createdAt) + une ligne par candidat (bookPushes/soutenances
// interclassés par date, puis réponse/démarrage/événements de mission/date de fin pour un
// gagnant, ou arrêt à la réponse pour un perdant) — voir buildSuiviDemandeLane().
// Démarrage → toutes les prolongations/pauses/sorties (modalMissionEvents est déjà trié par
// date, addMissionEvent() : itérer dans l'ordre donne tout l'historique, pas seulement le
// dernier événement comme le feraient effectiveEnd()/lastEndEvent()) → date de fin (ou "Sortie
// indéfinie"). Partagé entre buildSuiviDemandeLane() (candidature gagnée) et
// renderSuiviDemandeTimeline() (prestation créée directement, sans opportunité).
function buildMissionTimelinePoints(prest) {
  const points = [];
  const startDate = document.getElementById('f-start').value;
  if (startDate) points.push({ type: 'demarrage', date: startDate, label: 'Démarrage', color: 'var(--accent)' });

  modalMissionEvents.forEach(e => points.push({
    type: e.type, date: e.date, label: MISSION_EVENT_LABELS[e.type] || e.type,
    color: e.type === 'prolongation' ? 'var(--orange)' : e.type === 'pause' ? 'var(--blue)' : 'var(--red)',
  }));

  const endEvts = modalMissionEvents.filter(e => e.type === 'prolongation' || e.type === 'sortie_anticipee');
  const effEnd  = endEvts.length ? endEvts[endEvts.length - 1].date : document.getElementById('f-end').value;
  points.push(effEnd
    ? { type: 'fin', date: effEnd, label: 'Date de fin', color: 'var(--text-dim)' }
    : { type: 'fin-indefinie', date: null, label: 'Sortie indéfinie', color: 'var(--text-muted)', undated: true });
  return points;
}

function buildSuiviDemandeLane(cand, prest) {
  const pushPts = (cand.bookPushes || []).map(p => ({ type: 'push', date: p.date, label: 'Push', color: 'var(--blue)' }));
  const soutPts = (cand.soutenances || []).map(s => ({
    type: 'soutenance', date: s.date, label: 'Soutenance',
    color: s.resultat === 'validee' ? 'var(--green)' : s.resultat === 'refusee' ? 'var(--red)' : 'var(--blue)',
  }));
  const points = [...pushPts, ...soutPts].sort((a, b) => a.date.localeCompare(b.date));

  if (cand.status === 'gagnee' || cand.status === 'perdue') {
    const validees = (cand.soutenances || []).filter(s => s.resultat === 'validee').sort((a, b) => a.date.localeCompare(b.date));
    const allSout  = (cand.soutenances || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const retenue  = validees.length ? validees[validees.length - 1] : (allSout.length ? allSout[allSout.length - 1] : null);
    if (retenue) points.push({ type: 'reponse', date: retenue.date, label: 'Réponse', color: cand.status === 'gagnee' ? 'var(--green)' : 'var(--red)' });
  }

  if (cand.status === 'gagnee' && prest) points.push(...buildMissionTimelinePoints(prest));

  return {
    consultantId: cand.consultantId,
    status: cand.status,
    won: cand.status === 'gagnee',
    firstPushDate: points.find(p => p.type === 'push' || p.type === 'soutenance')?.date || null,
    points,
  };
}

// Le(s) candidat(s) gagnant(s) toujours en premier ; les autres triés par date de leur 1er push
// (le plus ancien en haut) — règle exacte demandée pour la frise.
function sortSuiviDemandeLanes(lanes) {
  return lanes.slice().sort((a, b) => {
    if (a.won !== b.won) return a.won ? -1 : 1;
    return (a.firstPushDate || '9999-99-99').localeCompare(b.firstPushDate || '9999-99-99');
  });
}

function renderTimelinePoint(pt) {
  return `<div class="sd-tl-point${pt.undated ? ' sd-tl-undated' : ''}">
    <span class="sd-tl-dot" style="--dot-color:${pt.color}"></span>
    <span class="sd-tl-label">${pt.label}</span>
    ${pt.undated ? '' : `<span class="sd-tl-date">${fmtD(pt.date)}</span>`}
  </div>`;
}

function renderTimelineLane(points, headerHtml, won) {
  const pointsHtml = points.map(renderTimelinePoint).join('<div class="sd-tl-connector"></div>');
  return `<div class="sd-timeline-lane${won ? ' sd-tl-lane-won' : ''}">
    <div class="sd-tl-lane-head">${headerHtml}</div>
    <div class="sd-tl-lane-points">${pointsHtml}</div>
  </div>`;
}

// Frise chronologique de "Suivre la demande" : #sd-timeline, entre les KPI et le bloc
// Prestation/Opportunité. Toujours affichée dès qu'il y a `prest` ou `opp` — avec `opp` : point
// "Détection" + une ligne par candidat ; sans `opp` (prestation créée directement) : une seule
// ligne, directement le cycle de la mission (démarrage → événements → fin), il y a assez de
// données pour ça même sans opportunité en amont.
function renderSuiviDemandeTimeline(prest, opp) {
  const el = document.getElementById('sd-timeline');
  if (!el) return;

  if (!opp) {
    if (!prest) { el.innerHTML = ''; return; }
    const cons = S.consultants.find(c => c.id === document.getElementById('f-cons').value);
    const headerHtml = `<span class="sd-tl-lane-name">${cons ? cons.name : 'Consultant supprimé'}</span>`;
    el.innerHTML = `<div class="sd-timeline-lanes">${renderTimelineLane(buildMissionTimelinePoints(prest), headerHtml, true)}</div>`;
    return;
  }

  const detectionHtml = `<div class="sd-tl-detection-row">${renderTimelinePoint({ label: 'Détection', date: opp.createdAt, color: 'var(--text-dim)' })}</div>`;

  const lanes = sortSuiviDemandeLanes(
    modalCandidatures.filter(c => c.consultantId).map(c => buildSuiviDemandeLane(c, prest))
  );
  const lanesHtml = lanes.map(lane => {
    const cons = S.consultants.find(c => c.id === lane.consultantId);
    const headerHtml = `<span class="sd-tl-lane-name">${cons ? cons.name : 'Consultant supprimé'}</span>
      <span class="status-pill pill-cand-${lane.status}">${candidatureStatusLabel(lane.status)}</span>`;
    return renderTimelineLane(lane.points, headerHtml, lane.won);
  }).join('');

  el.innerHTML = `${detectionHtml}<div class="sd-timeline-lanes">${lanesHtml}</div>`;
}

function refreshSuiviDemandeIfOpen() {
  if (!document.getElementById('suivi-demande-overlay').classList.contains('open')) return;
  if (suiviDemandeOpp && !suiviDemandePrest) { renderOppFollow(); return; }
  if (suiviDemandeGroupEntity) { refreshPrestFollow(); return; }
  {
    renderSuiviDemandeKpis(suiviDemandePrest, suiviDemandeOpp);
    renderSuiviDemandeTimeline(suiviDemandePrest, suiviDemandeOpp);
  }
}

// ─── VUE LISTE — bascule Consultants ⇆ Clients ────────────────────────────────
function setViewMode(v) {
  viewMode = v;
  document.querySelectorAll('.viewmode-btn').forEach(b => {
    const selected = b.dataset.vm === v;
    b.classList.toggle('active', selected);
    b.setAttribute('aria-selected', selected ? 'true' : 'false');
    // Roving tabindex (motif ARIA tabs) : seul l'onglet actif est atteint par Tab, les
    // flèches gauche/droite déplacent le focus entre les onglets (voir plus bas).
    b.tabIndex = selected ? 0 : -1;
  });
  // Les panneaux (#list-view, #gantt-rows) référencent l'onglet actif : un lecteur d'écran doit
  // pouvoir remonter de leur contenu à l'onglet qui les pilote, même après un changement de vue.
  document.getElementById('list-view').setAttribute('aria-labelledby', `tab-${v}`);
  document.getElementById('gantt-rows').setAttribute('aria-labelledby', `tab-gantt-${v}`);
  render();
}

// Motif ARIA tabs complet : flèches gauche/droite/Home/End déplacent le focus ET activent
// l'onglet visé (activation automatique — cohérent avec le clic, qui bascule déjà la vue
// instantanément). Un seul gestionnaire pour les 2 groupes d'onglets Consultants/Clients
// (Gantt et Vue liste), chacun cyclant dans son propre tablist.
document.querySelectorAll('[role="tablist"]').forEach(list => {
  list.addEventListener('keydown', (e) => {
    const tabs = Array.from(list.querySelectorAll('[role="tab"]'));
    const i = tabs.indexOf(document.activeElement);
    if (i === -1) return;
    let next = null;
    if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
    else if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
    else if (e.key === 'Home') next = tabs[0];
    else if (e.key === 'End') next = tabs[tabs.length - 1];
    if (!next) return;
    e.preventDefault();
    next.focus();
    setViewMode(next.dataset.vm);
  });
});

// ─── MODAL UTILS ─────────────────────────────────────────────────────────────
// Signalement accessible des champs obligatoires manquants : surbrillance visuelle
// (.field-invalid) + aria-invalid pour les lecteurs d'écran + texte inline (#err-<id>,
// affiché sous l'aide utilisateur du champ), en plus du toast.
function markFieldInvalid(id, message) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('field-invalid');
  el.setAttribute('aria-invalid', 'true');
  const err = document.getElementById('err-' + id);
  if (err) {
    err.textContent = message || 'Ce champ est invalide.';
    err.classList.add('visible');
  }
}
function clearFieldErrors(ids) {
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.remove('field-invalid');
      el.removeAttribute('aria-invalid');
    }
    const err = document.getElementById('err-' + id);
    if (err) {
      err.textContent = '';
      err.classList.remove('visible');
    }
  });
}
// ─── ACCESSIBILITÉ MODALES : focus au clavier ───────────────────────────────
// Sans ça, à l'ouverture d'une modale (souris ou clavier), le focus restait sur la page de
// fond — un utilisateur clavier ne pouvait remplir aucun champ (RGAA 7.3/12.6). Centralisé
// ici plutôt que répété dans chaque open*Modal, puisque les 4 modales de données ferment
// déjà toutes via closeModal(). Même logique de "bouton Annuler par modale" que overlayClick
// ci-dessous, réutilisée pour Échap.
const MODAL_CANCEL = {
  'prest-overlay': cancelPrestModal,
  'opportunite-overlay': cancelOpportuniteModal,
  'suivi-demande-overlay': cancelSuiviDemande,
  'commercial-overlay': cancelCommercialModal,
  'prestation-reglages-overlay': cancelPrestationReglagesModal,
};
let modalTrigger = null;

function getFocusable(container) {
  return Array.from(container.querySelectorAll(
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )).filter(el => el.offsetParent !== null);
}

// À appeler à la fin de chaque open*Modal, une fois la modale entièrement remplie/affichée.
// Le focus va au 1er champ du corps de la modale (pas au bouton "Fermer" du header quand il
// existe — cons-overlay en a un, prest/opportunite-overlay n'en ont pas : sans ce choix,
// le 1er arrêt du Tab changerait selon la modale ouverte).
function openModalA11y(overlayId) {
  modalTrigger = document.activeElement;
  const overlay = document.getElementById(overlayId);
  const body = overlay.querySelector('.modal-body');
  const focusable = getFocusable(body || overlay);
  if (focusable.length) focusable[0].focus();
}

// Piège le Tab dans la modale ouverte, et route Échap vers son bouton Annuler (mêmes
// vérifications d'unsaved-changes que la croix/le clic en dehors).
document.addEventListener('keydown', (e) => {
  const overlay = document.querySelector('.modal-overlay.open');
  if (!overlay) return;
  if (e.key === 'Escape') {
    // Cas particulier : "Qui êtes-vous ?" ne doit pas pouvoir se fermer sans choix tant
    // qu'aucun profil n'a jamais été validé (1er chargement) — seul un re-changement de
    // profil (currentProfile déjà défini) peut être annulé sans effet.
    if (overlay.id === 'profile-overlay' && !currentProfile) return;
    (MODAL_CANCEL[overlay.id] || (() => closeModal(overlay.id)))();
    return;
  }
  if (e.key !== 'Tab') return;
  const focusable = getFocusable(overlay);
  if (!focusable.length) return;
  const first = focusable[0], last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

function closeModal(overlayId) {
  document.getElementById(overlayId).classList.remove('open');
  if (modalTrigger) { modalTrigger.focus(); modalTrigger = null; }
}
function overlayClick(e, id) {
  if (e.target.id !== id) return;
  (MODAL_CANCEL[id] || (() => closeModal(id)))();
}

// ─── CHART TOOLTIP (au clic) ─────────────────────────────────────────────────
function showPointTooltip(anchorEl, html) {
  const tip = document.getElementById('chart-tooltip');
  tip.innerHTML = html;
  const rect = anchorEl.getBoundingClientRect();
  tip.style.left = (rect.left + rect.width / 2) + 'px';
  tip.style.top  = (rect.top - 8) + 'px';
  tip.classList.add('visible');
}
function hidePointTooltip() {
  document.getElementById('chart-tooltip').classList.remove('visible');
}
document.addEventListener('click', (e) => {
  if (!document.getElementById('chart-tooltip').contains(e.target)) hidePointTooltip();
});
document.addEventListener('scroll', hidePointTooltip, true);

// ─── TOAST ───────────────────────────────────────────────────────────────────
let toastTimeout = null;
function showToast(msg, type='success') {
  const t = document.getElementById('toast');
  // Préfixe textuel : ne pas coder l'info uniquement par la couleur de bordure (WCAG 1.4.1),
  // et rend le message intelligible même sans percevoir la couleur (lecteur d'écran compris).
  const prefix = type === 'error' ? 'Erreur : ' : 'Succès : ';
  t.textContent = prefix + msg;
  t.className = `show ${type}`;
  // Les erreurs restent affichées plus longtemps : messages en général plus longs/importants
  // à lire qu'une simple confirmation.
  const duration = type === 'error' ? 4500 : 2500;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(()=>{ t.className=''; }, duration);
}

// ─── INIT VIEW ────────────────────────────────────────────────────────────────
document.getElementById('gantt-container').style.display = 'flex';
document.getElementById('gantt-container').style.flexDirection = 'column';
document.getElementById('list-view-container').style.display  = 'none';
document.getElementById('stats-view').style.display = 'none';

// Navigation clavier dans le Gantt : flèches ← → une fois la chronologie focus (clic ou Tab).
document.getElementById('gantt-scroll').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft')  { e.preventDefault(); scrollGanttBy(-1); }
  if (e.key === 'ArrowRight') { e.preventDefault(); scrollGanttBy(1);  }
});
