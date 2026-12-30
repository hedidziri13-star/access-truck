# Data Plan

## Context provenance
- `Reconstruis l'application « Access Truck by Dziri Corporate » en version serveur, en gardant toutes les fonctions actuelles` (verbatim request; l'ancienne version statique `gps-camion-france/index.html`, 247 Ko, est la référence fonctionnelle relue : profils véhicules, cascade, tournée, scan de limitations)
- `les limitations de tonnage doivent être données pour toute la France… les limites OpenStreetMap (maxweight) sont la source principale partout en France, et data.gouv.fr vient en complément là où un jeu existe et est lisible. Quand une zone n'est couverte par aucune source, l'appli le signale honnêtement` (rappel de Hedi transmis en cours de build ; structure du scan et encadré Sources)
- `Ils s'inscrivent eux-mêmes` + lien `Mot de passe oublié` (verbatim ; comptes en base serveur, inscription libre)
- `Ne pas publier l'appli, elle reste en phase de test` (verbatim ; aucune publication, mentions légales en phase de test)
- Aucun exemple de trajet codé en dur (Notre-Dame de la Garde / rue de l'Horloge sont des exemples de vérification seulement, d'après la conversation parente).

## Tested sources
### API Adresse (BAN, data.gouv.fr) — recherche d'adresses automatique
**Used by**: champ adresse côté client en direct depuis le navigateur (suggestions pendant la frappe), action `searchPlaces` en secours (+ Nominatim), géocodage inverse des alertes côté serveur
**Test command**: `curl -s 'https://api-adresse.data.gouv.fr/search/?q=rue%20Roquepertuse%2013127&limit=3'` ; CORS vérifié le 29/12/2026 : `access-control-allow-origin: *`, donc appelable depuis le téléphone de l'utilisateur.
**Sample output**: `Rue de Roquepertuse 13127 Vitrolles`, coordonnées [5.246, 43.448], type street — le cas rue + code postal → ville fonctionne.
**Processing**: classement maison (rue exacte, code postal), secours serveur/Nominatim, erreur visible avec bouton Réessayer si les deux canaux échouent (jamais de silence), saisie de coordonnées GPS (décimal, DMS, slash) parsée côté client. Correction du 29/12/2026 après signalement d'une testeuse sur la version publiée : la recherche ne passait que par le serveur et l'échec était avalé sans message. Deuxième correction le 29/12/2026 (même signalement, nouveau lien toujours muet) : les canaux s'enchaînaient avec 8 s de timeout chacun (direct → serveur → Nominatim, jusqu'à ~24 s sans rien à l'écran) ; désormais direct téléphone et serveur partent en parallèle, première réponse non vide gagnante, API Adresse et Nominatim aussi en parallèle côté serveur, timeouts 6 s, indicateur « Recherche d'adresses en cours… » dès la frappe, champ remonté au-dessus du clavier mobile. Bascule sur le nouvel hôte officiel `https://data.geopf.fr/geocodage/` (search + reverse, CORS `*`, même format GeoJSON, vérifié par curl le 29/12/2026 : « rue Roquepertuse 13127 » → Rue de Roquepertuse 13127 Vitrolles), l'ancien `api-adresse.data.gouv.fr` étant décommissionné (en-têtes de dépréciation constatés).

### Valhalla (openstreetmap.de) — itinéraire poids lourd
**Used by**: action `computeRoute` (itinéraire simple, multi-destination par tronçons, cascade véhicules, tournée)
**Test command**: `curl -X POST https://valhalla1.openstreetmap.de/route` costing truck, 32 t, 3,80 m, hazmat, Vitrolles→Aix-en-Provence
**Sample output**: status 0, 39,09 km, 2629 s, 34 manœuvres en français (`Tournez à droite dans Rue de l'Anglais.`), shape encodée présente. Un premier essai vers Marseille centre a dépassé 25 s sans réponse : timeouts + retry + erreur honnête prévus.
**Processing**: costing truck (hauteur/largeur/longueur/poids/essieux/hazmat), auto pour VL ; écart d'arrivée > 1 km = destination non atteinte → cascade vers véhicule plus petit ; no-route (400/442-444) distingué d'une panne du calculateur.

### Overpass (OpenStreetMap) — limitations partout en France (source principale)
**Used by**: action `computeRoute` (scan le long du trajet : maxweight, maxweightrating, maxheight, maxwidth, maxlength, maxaxleload, hgv, hazmat)
**Test command**: `curl -X POST https://overpass-api.de/api/interpreter` + miroirs kumi.systems et private.coffee, way[maxweight] autour d'un point
**Sample output**: les trois miroirs ont répondu 504 « server too busy » pendant la planification (saturation connue, déjà observée dans l'ancienne version). Le scan reste la source principale : requêtes chunkées le long du trajet, miroirs en rotation, timeouts courts ; en cas d'échec total, verdict « Parcours à vérifier » et encadré Sources honnête, jamais un faux « accès possible ».
**Processing**: échantillonnage d'ancres le long de la géométrie, relation géométrique tronçon/itinéraire (traversé, proche, évité), alertes « Dérogation nécessaire ici » (lieu + limite chiffrée) et « Autorisation nécessaire ici » (hazmat), raison d'accès VL/impossible depuis les tags de destination.

### data.gouv.fr — complément limitations par territoire
**Used by**: action `computeRoute` (catalogue + jeux GeoJSON lisibles des départements traversés)
**Test command**: `curl -s 'https://www.data.gouv.fr/api/1/datasets/?q=limitations%20tonnage&page_size=3'`
**Sample output**: catalogue répond (ex. Département de la Lozère) ; `geo.api.gouv.fr/communes?nom=Vitrolles` répond aussi (centres de communes).
**Processing**: complément seulement là où un jeu existe et est lisible en GeoJSON ; statut par jeu affiché dans l'encadré Sources ; déduplication avec les alertes OSM ; jamais de champ de dérogation.

## Décisions prises sans réponse possible (phase de test)
- Comptes : inscription libre en base serveur (mot de passe haché PBKDF2, sessions hachées). Le premier compte inscrit est le propriétaire (tableau de bord : inscrits, connexions, bloquer/supprimer). Le propriétaire Muse (viewer.isOwner) voit aussi le tableau de bord.
- Mot de passe oublié : l'artefact n'a pas de canal d'envoi de mail ; le lien crée une demande et un code de réinitialisation visible dans le tableau de bord du propriétaire, qui le transmet ; l'utilisateur saisit code + nouveau mot de passe. Aucun faux « mail envoyé ».
- Feuille de route : vue imprimable propre (impression depuis le navigateur), copie du texte, envoi préparé SMS/mail (mailto/sms), jamais WhatsApp. Le bouton Envoyer de la tournée prépare le message chauffeur complet (départ, destination, véhicule, verdict, alertes) ; pas de lien lu depuis l'adresse de la page.
- Contact : formulaire sauvegardé en base, visible dans le tableau de bord ; mentions légales éditables par le propriétaire (aucun SIRET/adresse inventés).

## Long-term data behavior
- **Refresh policy**: aucune donnée externe stockée ; itinéraires et limitations calculés à la demande à chaque calcul, sources et heure affichées.
- **Growth**: comptes, camions, itinéraires/tournées sauvegardés, messages de contact, journal de connexions — par compte, supprimables.
- **Ordering**: arrêts multi-destination et camions de tournée dans l'ordre donné, jamais réorganisés.
- **Time semantics**: dates/heures affichées en heure locale du lecteur ; durées d'itinéraire = estimation du calculateur.

## Rejected approaches
- **Tried**: Overpass en source unique synchrone sans repli.
  **Why rejected**: 504 constatés sur les trois miroirs ; miroirs + chunking + verdict honnête « à vérifier » indispensables.
- **Tried**: réinitialisation de mot de passe par mail automatique.
  **Why rejected**: aucun canal mail dans l'artefact ; code transmis par le propriétaire plutôt qu'un faux envoi.

## Ajout 29 décembre 2026 — classes ADR et descriptif d'itinéraire
- Demande : choix des 9 classes ADR dans le profil (défaut classe 3 GNR UN 1202, « Pas de matières dangereuses » possible), par camion en Tournée, restrictions/alertes adaptées à la classe ; descriptif GPS étape par étape dans le résultat et la feuille de route (simple, multi-destination, Tournée).
- OpenStreetMap `hazmat` : `hazmat=no` = interdiction matières dangereuses ; le suffixe `hazmat:B/C/D/E=no` marque un tunnel de catégorie B/C/D/E (code de restriction en tunnels, pas la classe ADR). Source : https://wiki.openstreetmap.org/wiki/Key:hazmat
- Catégories de tunnels ADR A à E et codes de restriction (colonne 15 du tableau A) : https://prepaadr.fr/guides/code-tunnel-adr — exemples vérifiés : UN 1202 (GNR/gazole) code D/E, UN 1830 (acide sulfurique) code E, UN 1965 (GPL) code B/D, UN 1005 (ammoniac) code C/D.
- Batteries au lithium UN 3480/3481 : classe 9, code de restriction en tunnels E. Source : https://palen-adr.eu/adr-case/regles-adr-transport-un-3480-batteries-lithium-ionique
- Valhalla truck costing : seul un booléen `hazmat` existe (pas de classe) ; la classe choisie est donc appliquée aux alertes, tunnels et rappels côté serveur, le calculateur évitant les interdictions ADR génériques répertoriées. Source : https://raw.githubusercontent.com/valhalla/valhalla/3.9.0/docs/docs/api/route/api-reference.md
- Descriptif : manœuvres Valhalla en français déjà renvoyées par tronçon, désormais affichées par défaut et incluses dans la feuille de route / le message chauffeur.

## Diagnostic 30 décembre 2026 — recherche d'adresses toujours signalée en panne
- Vérification : le lien public partagé montre « une copie d'une version antérieure » (état de partage de l'artefact), donc sans les corrections des 29 décembre (canaux direct + serveur en parallèle, hôte data.geopf.fr, indicateur « Recherche d'adresses en cours… »). La testeuse testait l'ancienne copie. La republication/mise à jour du lien public se fait depuis l'appli par le propriétaire ; le constructeur ne peut pas la faire.
- Version actuelle testée comme une utilisatrice sur mobile (compte de test, écran Itinéraire) : saisie « rue Roquepertuse 13127 » → suggestion « Rue de Roquepertuse 13127 Vitrolles » affichée, sélection OK, destination « Aix-en-Provence » OK, calcul automatique démarré. Le canal direct navigateur étant bloqué dans l'environnement de test, c'est le canal serveur seul qui a répondu : il suffit.
- API Adresse vérifiée directement : https://data.geopf.fr/geocodage/search/?autocomplete=1&limit=10&q=rue%20Roquepertuse%2013127 → 200, « Rue de Roquepertuse 13127 Vitrolles ».
- Durcissement ajouté : délai maximal de 12 s côté client sur le canal serveur (avant : indicateur potentiellement infini si l'action traînait et que le canal direct échouait), puis message d'erreur + « Réessayer ». Repère visible en pied de page : « Version du 30 décembre 2026 (recherche d'adresses corrigée) » pour vérifier d'un coup d'œil que le lien public montre bien la nouvelle version après republication.
