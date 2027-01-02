# Access Truck — variante autonome (Railway)

Variante autonome de l'appli **Access Truck by Dziri Corporate** (GPS poids
lourds France : itinéraires 32 t / 44 t, limitations de tonnage, ADR, tournées,
comptes avec tableau de bord propriétaire), prête à déployer sur **Railway
gratuit (0 $, sans carte bancaire)**.

C'est la même appli que l'artefact Muse `access-truck`, sans le SDK Muse
(`@hatch/space-sdk` n'est pas publié sur npm) : serveur HTTP Bun + SQLite
(Drizzle), client React. L'artefact Muse d'origine n'est pas modifié et sa
base n'est pas copiée : cette variante repart d'une **base neuve**.

## Ce qui a changé par rapport à la version Muse

- **Serveur** : nouveau point d'entrée `server/src/index.ts` (Bun.serve) —
  sert `client/dist` en statique, expose `POST /actions` (même protocole :
  `{ action, args }` → `{ data }` / `{ error }`), `GET /api/health`.
- **SDK remplacé** : `server/src/sdk.ts` (defineAction, Ctx, ActionsModule)
  et `client/src/api.ts` (client fetch classique) ; `client/src/query-client.ts`
  (QueryClient local) ; `client/src/safe-area.tsx` ; `client/src/fields.ts`
  (attributs de champs dérivés des schémas zod) ; `client/src/map.tsx`
  (carte Leaflet + tuiles OpenStreetMap, à la place de la carte Meta).
- **Dépendances `file:` remplacées** : `lucide-react@0.469.0` depuis npm ;
  `@hatch/space-sdk` réécrit (non publié).
- **Propriétaire** : le premier compte inscrit devient propriétaire ; un
  compte inscrit avec l'e-mail `OWNER_EMAIL` est aussi propriétaire.
- **Base** : migrations Drizzle 0001-0006 appliquées au démarrage.

## Lancer en local

```bash
bun install
bun run build     # build serveur + client
bun run start     # http://localhost:3000
```

Variables (voir `.env.example`) : `PORT` (3000 par défaut),
`DATABASE_PATH` (`./data/app.db` par défaut), `OWNER_EMAIL`,
`NODE_ENV=production`, et pour l'envoi d'e-mail `RESEND_API_KEY` +
`EMAIL_FROM` (voir « Mot de passe oublié par e-mail » ci-dessous).
Aucune clé API nécessaire (data.geopf.fr, Valhalla,
Overpass, Nominatim, data.gouv.fr sont publics et sans clé).

## Mot de passe oublié par e-mail

Quand un utilisateur clique « Mot de passe oublié », il reçoit un code à
8 chiffres par e-mail (valable 2 h, 5 essais maximum, un seul envoi toutes
les 5 minutes par compte), puis saisit ce code avec son nouveau mot de
passe. La réponse ne révèle jamais si le compte existe.

L'envoi passe par **Resend** (offre gratuite vérifiée le 2 janvier 2027 :
**3 000 e-mails/mois, 100/jour maximum, 3 domaines vérifiés, sans carte
bancaire**). Sans configuration, rien ne casse : le propriétaire transmet
le code comme avant, depuis son tableau de bord (« Générer un code »).

Ce que le propriétaire doit faire (une fois) :

1. Créer un compte gratuit sur **resend.com** (e-mail + mot de passe,
   aucune carte bancaire demandée).
2. Dans Resend → **Domains** → **Add Domain**, ajouter un domaine dont il
   possède le DNS (par exemple un sous-domaine `mail.<son-domaine>.fr`,
   recommandé pour isoler la réputation d'envoi). Resend donne des
   enregistrements DNS à ajouter (SPF, DKIM) : les copier chez le
   fournisseur du domaine, puis attendre que Resend affiche le domaine
   comme vérifié (souvent quelques minutes, jusqu'à 72 h).
   Sans domaine vérifié, Resend n'envoie qu'à l'adresse du compte :
   l'envoi aux utilisateurs ne marchera pas.
3. Dans Resend → **API Keys** → **Create API Key**, créer une clé
   (permission « Sending access ») et la copier aussitôt (elle ne
   s'affiche qu'une fois).
4. Sur Railway → service Access Truck → **Variables**, ajouter :
   `RESEND_API_KEY=<la clé copiée>` et
   `EMAIL_FROM=Access Truck <contact@<son-domaine>>` (l'adresse doit
   appartenir au domaine vérifié à l'étape 2). Redéployer (Railway le fait
   tout seul quand une variable change).
5. Tester : se déconnecter, « Mot de passe oublié », saisir l'e-mail d'un
   compte de test, vérifier la réception du code (penser aux spams).

Limites à connaître : au-delà de 100 e-mails/jour ou 3 000/mois, Resend
rejette l'envoi (l'utilisateur ne reçoit rien, mais sa demande reste
enregistrée et le propriétaire peut toujours lui transmettre un code
depuis le tableau de bord). Si la clé est invalide ou absente, l'appli
bascule toute seule sur le flux par code du propriétaire.

Premier compte inscrit = propriétaire (tableau de bord, blocage de comptes,
codes de réinitialisation « Mot de passe oublié »).

## Déployer sur Railway gratuit

1. Créer un **compte Railway gratuit** (railway.com, e-mail suffit, **sans
   carte bancaire**) et un **compte GitHub gratuit**.
2. Pousser ce dossier dans un dépôt GitHub (branche `main`) :
   ```bash
   git init && git add . && git commit -m "Access Truck autonome"
   git remote add origin <url-du-depot> && git push -u origin main
   ```
3. Railway → nouveau projet → **Deploy from GitHub Repo** → choisir le
   dépôt. Le `Dockerfile` est détecté automatiquement (`railway.toml`).
4. **Volume persistant** : dans le service, créer un volume de 0,5 Go monté
   sur `/data` (sans lui, comptes/camions/itinéraires disparaissent à chaque
   redéploiement — le système de fichiers Railway est éphémère).
5. **Variables** du service : `DATABASE_PATH=/data/app.db`,
   `OWNER_EMAIL=hedi.dziri@sfr.fr`, `NODE_ENV=production` (`PORT` est
   injecté par Railway). Pour l'envoi d'e-mail du « Mot de passe oublié »,
   ajouter aussi `RESEND_API_KEY` et `EMAIL_FROM` (voir la section
   dédiée ; sans elles, le propriétaire transmet le code comme avant).
6. Une fois déployé : ouvrir `https://<nom>.up.railway.app`, s'inscrire en
   premier (compte propriétaire), tester la recherche d'adresses
   (`rue Roquepertuse 13127` → Vitrolles) et un calcul Vitrolles → Aix.

## Limites du gratuit Railway (à connaître)

- Le service **s'endort après 5 à 10 min sans trafic** ; la première requête
  après le réveil peut donner une **502**, puis ça marche. Les nouveaux
  comptes ont un **Trial de 30 jours sans endormissement**.
- Pas de domaine personnalisé : adresse en `*.up.railway.app`.
- **5 $ de crédits/mois, sans report** ; crédits épuisés = services arrêtés
  jusqu'au cycle suivant (données conservées, rien n'est facturé).
- **Sauvegarde** : copier régulièrement `/data/app.db` hors plateforme (le
  volume seul n'est pas une sauvegarde externalisée).
- Pour vendre plus tard : plan Hobby 5 $/mois (toujours allumé) + Stripe —
  exige une carte bancaire et une micro-entreprise.
