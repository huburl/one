# huburl/one, mots de passe à usage unique (`huburl.github.io/one`)

**huburl/one** partage un mot de passe, une clé d’accès ou toute information sensible par un lien
qui ne peut être ouvert **qu’une seule fois** : après lecture, le contenu est détruit, pour tout
le monde, y compris pour vous. C’est le troisième outil de la famille **huburl**, à côté de
[`manage`](https://github.com/huburl/manage) et [`-`](https://github.com/huburl/-) (liens courts)
et de [`paste`](https://github.com/huburl/paste) (pastebin) — les quatre dépôts partagent le même
projet Firebase.

Site statique en JavaScript natif (pas de framework, pas de build) + Firebase (Auth et Firestore
uniquement).

## Chiffrement de bout en bout (zero-knowledge)

Contrairement aux liens courts de `manage`, le contenu d’un secret **n’est jamais lisible par le
serveur** :

1. À la création, le navigateur chiffre le texte (AES-GCM 256 bits) avec une clé aléatoire de 32
   octets générée localement.
2. Seul le **chiffré** (`ciphertext`, `iv`) est envoyé à Firestore. La clé de déchiffrement ne
   voyage que dans le **fragment de l’URL** (après le `#`, ex. `?s=ID#k=CLÉ`) : les fragments ne
   sont jamais transmis au serveur, ni par le navigateur, ni dans les journaux d’accès.
3. En option, un **mot de passe** supplémentaire peut être exigé : il sert de second facteur
   dérivé par PBKDF2 (150 000 itérations). Il faut alors connaître à la fois le lien et le mot de
   passe pour déchiffrer.
4. À la première lecture réussie, le document est **supprimé** de Firestore. Un mot de passe
   erroné ne détruit rien : seule une lecture réussie brûle le secret.

Conséquence assumée : **si le lien est perdu, même le créateur ne peut pas récupérer le
contenu.** Ce n’est pas un défaut, c’est la garantie de confidentialité du produit — dites-le aux
utilisateurs dans votre documentation interne.

## Fonctionnalités

- **Liens courts** : chaque secret est partagé par un lien court du lecteur huburl,
  `https://huburl.github.io/-/CODE#k=CLÉ`, comme les liens de `manage`. Le lien court
  (`links/CODE`) ne mène qu’à `one/?s=ID` : la clé de déchiffrement reste **uniquement** dans le
  fragment `#k=…`, que le lecteur recopie au moment de la redirection — elle n’est jamais
  enregistrée nulle part. Connecté, le lien apparaît aussi dans `manage` (tag `one`).
- **Sans compte** : création possible, mais le secret est **supprimé au plus tard 5 jours**
  après sa création (plafond imposé aussi par les règles Firestore, purge par GitHub Actions).
  « Mes secrets » liste alors ceux de l’onglet courant, gardés dans le **sessionStorage**
  (identifiant, code court, étiquette, jeton de rattachement — jamais le contenu ni la clé),
  avec révocation possible.
- **Connexion Google ou e-mail + mot de passe** (création de compte, mot de passe oublié). À la
  connexion, les secrets créés sans compte dans l’onglet sont **rattachés au compte**
  automatiquement : étiquette privée, statut (en attente / lu / expiré) et **révocation** avant
  lecture — sans jamais pouvoir revoir le contenu.
- Expiration même si le lien n’est jamais ouvert (10 min à 30 jours connecté, 5 jours au plus
  sans compte).
- Mot de passe additionnel optionnel.
- Page de lecture : confirmation explicite avant révélation (« Révéler le secret »), pour éviter
  toute lecture accidentelle sur un écran partagé.

## Structure

```
one/
├── index.html             # création, révélation (?s=ID#k=CLÉ) et tableau de bord
├── manifest.webmanifest
├── sw.js                  # service worker : coquille statique en cache (installation PWA,
│                          # ouverture hors ligne) — ignore toute requête vers Firebase
├── firebase.json          # déploiement des règles et index Firestore uniquement
├── .firebaserc
├── firestore.rules        # règles du PROJET — valent pour les quatre dépôts huburl
├── firestore.indexes.json
├── css/
│   └── style.css          # ⟷ partagé avec paste/
├── js/
│   ├── firebase-config.js # configuration + adresses des quatre dépôts    ⟷ partagé
│   ├── firebase.js  auth.js  utils.js                                    ⟷ partagés
│   ├── login-dialog.js    # connexion Google / e-mail + mot de passe       ⟷ partagé avec paste
│   ├── shortlinks.js      # liens courts, mode sans compte, rattachement   ⟷ partagé avec paste
│   ├── pending.js         # éléments sans compte de l'onglet (sessionStorage) ⟷ partagé
│   ├── crypto.js          # chiffrement AES-GCM / PBKDF2 (propre à « one »)
│   ├── secrets.js         # accès Firestore (secrets/, secretMeta/)
│   └── app.js             # logique de l'application
├── icons/
├── scripts/
│   ├── purge-anonymous.mjs # purge des éléments sans compte de plus de 5 jours  ⟷ partagé
│   └── package.json
└── .github/workflows/
    └── purge-anonymous.yml # lance le script toutes les heures
```

**Fichiers partagés** entre `one` et `paste` (et, pour les trois premiers, avec `manage`/`-`) :
`js/firebase-config.js`, `js/firebase.js`, `js/auth.js`, `js/utils.js`, `css/style.css`,
`firestore.rules` et `firestore.indexes.json` (et, entre `one` et `paste` : `js/login-dialog.js`,
`js/shortlinks.js`, `js/pending.js`, `scripts/purge-anonymous.mjs`) doivent rester identiques dans tous les dépôts concernés. Après une
modification, recopiez-les.

## Mise en place

### 1. GitHub

Créez le dépôt **`one`** dans l’organisation `huburl`, poussez ce dossier, puis *Settings → Pages
→ Deploy from a branch → `main` / `(root)`*. Vérifiez que `https://huburl.github.io/one/` affiche
la page de création.

### 2. Firebase (même projet `urlhub-f4ef0` que les autres dépôts huburl)

1. **Authentication → Sign-in method** : activez **Google** (déjà fait pour `manage`) **et
   Email/Password** (sans « Email link »). Gardez le réglage par défaut *Settings → User account
   linking → Link accounts that use the same email*, pour qu’une même adresse ne crée qu’un seul
   compte, qu’on se connecte par Google ou par mot de passe.
2. **Authentication → Settings → Authorized domains** : `huburl.github.io` doit déjà y figurer.
3. **Firestore** : déployez les règles ET les index depuis ce dossier (ou n’importe quel autre
   dépôt huburl, les deux fichiers sont identiques partout) :
   ```
   firebase deploy --only firestore:rules,firestore:indexes
   ```
   Les index composites (`secrets`, `links`, `claims`) sont nécessaires à la purge automatique.
4. **Effacement automatique (filet de sécurité)** : Firestore → *Time-to-live* → *Create
   policy* → collection **`secrets`**, champ **`purgeAt`** ; idem pour **`claims`** / `purgeAt`.

### 3. Purge des éléments créés sans compte (GitHub Actions)

Le workflow `.github/workflows/purge-anonymous.yml` tourne **toutes les heures** et supprime les
éléments créés sans compte depuis plus de **5 jours** (avec leurs liens courts et leurs jetons de
rattachement). Les éléments rattachés à un compte ne sont jamais touchés.

1. Console Google Cloud du projet → *IAM → Comptes de service* → créez un compte de service
   dédié (ex. `huburl-purge`) avec le seul rôle **Cloud Datastore User**
   (`roles/datastore.user`), puis *Clés → Ajouter une clé → JSON*.
2. Dépôt GitHub → *Settings → Secrets and variables → Actions → New repository secret* :
   nom **`FIREBASE_SERVICE_ACCOUNT`**, valeur = tout le contenu du fichier JSON. Supprimez
   ensuite le fichier local (c’est un identifiant sensible : ne le commitez jamais).
3. Onglet *Actions* → « Purge des éléments sans compte (5 jours) » → *Run workflow* en cochant
   « Simulation » pour vérifier l’accès, puis sans la cocher.

⚠️ GitHub suspend les workflows planifiés d’un dépôt public sans activité depuis 60 jours :
réactivez-le depuis l’onglet *Actions* si besoin. La politique TTL ci-dessus reste le filet de
sécurité (Firestore l’applique en général dans les 24 h qui suivent `purgeAt`).

### 4. Adresses

Dans `js/firebase-config.js` (des quatre dépôts), vérifiez :

```js
oneUrl: "https://huburl.github.io/one",
```

## Modèle de données

- `secrets/{id}` (**public**, chiffré) : `ownerId` (nul si créé anonymement), `ciphertext`, `iv`,
  `hasPassphrase`, `expiresAt`, `purgeAt`, `createdAt`. Supprimé à la première lecture.
- `secretMeta/{id}` (**privé**, créé si connecté ou au rattachement) : `ownerId`, `label`,
  `hasPassphrase`, `expiresAt`, `burnedAt` (posé dès que `secrets/{id}` est détruit), `linkCode`,
  `createdAt`.
- `links/{CODE}` (**public**) : lien court vers `one/?s=ID` (`origin: "one"`, **sans la clé**) ;
  `linkMeta/{CODE}` (**privé**) si l’auteur est connecté — le lien est alors listé dans `manage`.
- `claims/{jeton}` (**illisible**) : créé avec un secret sans compte, il prouve la création et
  permet le rattachement à un compte (jeton gardé dans le sessionStorage, à usage unique).
- `claimToken` : posé sur `secrets/{id}` et `links/{CODE}` au rattachement (jeton déjà consommé).

## Lancer en local

```
npx serve .        # puis http://localhost:3000/
```

## Limites connues

- Le service worker met en cache les fichiers statiques (`css/`, `js/`, icônes) : après une
  modification de l’un d’eux, incrémentez `CACHE` dans `sw.js` (ex. `huburl-one-v3`) pour que les
  appareils qui ont déjà installé l’application reçoivent la nouvelle version.
- Pas de récupération possible en cas de lien perdu (voir plus haut — c’est volontaire).
- Dépendances CDN : SDK Firebase 10.12.2, Google Fonts.
- Un secret créé sans compte n’est retrouvable que dans l’onglet où il a été créé (sessionStorage) :
  fermer l’onglet avant de se connecter empêche son rattachement.
- Un secret rattaché à un compte garde l’expiration choisie à sa création (5 jours au plus).
- Les règles n’acceptent comme destination d’un lien court sans compte que
  `https://huburl.github.io/one/?s=…` et `…/paste/?p=…` : adaptez `isHuburlTarget()` dans
  `firestore.rules` si vous changez de domaine.
- Le lien court d’un secret sans compte révoqué reste en place jusqu’à la purge (il mène alors
  à « Secret introuvable »).
