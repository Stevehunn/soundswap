# Guide de publication et de mise à niveau Windows

Ce guide décrit le processus réellement implémenté dans `.github/workflows/release.yml` et les vérifications qui nécessitent encore une machine Windows.

## Rôle des workflows

| Workflow | Déclenchement | Vérifications ou artefacts |
| --- | --- | --- |
| **Build & Test** | Push sur `main` ou pull request ciblant `main` | Tests de régression frontend, formatage Rust, Clippy, vérifications/tests Rust et compilation Cargo en mode release sur Windows. Une exécution réussie ne crée **pas** de MSI et ne publie aucun artefact. |
| **Build & Release** | Push d'un tag correspondant à `v*` | Vérifie le secret de clé privée updater, synchronise les versions Cargo et Tauri avec le tag dans l'environnement temporaire, construit les artefacts MSI signés, génère `latest.json` et publie le MSI, sa signature et le manifeste dans GitHub Releases. |

La configuration Tauri génère actuellement **uniquement un installateur MSI Windows x64**. Ne pas attendre d'installateur NSIS ni d'artefact provenant de Build & Test.

## Avant de créer un tag de publication

1. Fusionner les changements prévus dans `main`.
2. Vérifier que la dernière exécution **Build & Test** sur `main` est réussie.
3. Examiner les changements visibles par l'utilisateur et mettre à jour `CHANGELOG.md`.
4. Choisir un nouveau tag de version sémantique (par exemple `vX.Y.Z`). Ne jamais réutiliser un tag ou une release existante.
5. Vérifier la présence des deux secrets Actions dans **Settings → Secrets and variables → Actions** :
   - `TAURI_SIGNING_PRIVATE_KEY` : clé privée Tauri updater.
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` : mot de passe de la clé ; ce secret peut être vide uniquement si la clé a été créée sans mot de passe.
6. Vérifier que la clé publique updater de `tauri.conf.json` correspond toujours à la clé privée stockée dans GitHub Actions. La clé privée ne doit jamais être commitée ni partagée.

Le workflow extrait la version depuis le tag et exécute `scripts/sync-version.ps1 -Version <version>`. Le script synchronise `Cargo.toml`, `Cargo.lock` et `tauri.conf.json` uniquement dans l'environnement temporaire du runner. Ces modifications ne sont pas commitées dans `main`.

Pour vérifier localement la cohérence des versions du checkout :

```powershell
./scripts/sync-version.ps1 -Check
```

Pour modifier volontairement les trois fichiers de version dans une branche de développement, exécutez le script avec la version souhaitée, puis commitez les changements :

```powershell
./scripts/sync-version.ps1 -Version 1.4.3
./scripts/sync-version.ps1 -Check
```

Remplacez `1.4.3` par la version souhaitée. Cette modification manuelle est facultative pour une publication normale par tag : le workflow de release effectue automatiquement la synchronisation dans son runner.

## Publier

Exécuter ces commandes depuis un checkout propre et à jour, après avoir choisi la nouvelle version :

```bash
git checkout main
git pull --ff-only origin main
git tag vX.Y.Z
git push origin vX.Y.Z
```

Remplacer les deux occurrences de `vX.Y.Z` par le même numéro de version sémantique, par exemple `v1.4.3`. Le push du tag déclenche **Build & Release**. Ne pas créer un autre tag pour réessayer après un échec : examiner et corriger le workflow, puis suivre la procédure de récupération de tag/release approuvée par le projet.

## Vérifier la release publiée

Attendre la réussite de **Build & Release**, puis ouvrir la GitHub Release correspondante et vérifier :

- Le tag et la version affichée correspondent à la version souhaitée.
- L'installateur MSI x64 attendu est présent.
- Le fichier `.msi.sig` correspondant est présent.
- Le fichier `latest.json` est présent.
- La version du manifeste correspond au tag sans le préfixe `v`.
- L'entrée Windows x64 du manifeste pointe vers le MSI de ce même tag et contient la signature générée.

Le workflow vérifie lui-même la présence du MSI et de sa signature avant la publication. Les contrôles ci-dessus constituent une vérification opérateur des fichiers publiés ; une CI Build & Test verte ne prouve pas qu'une release a été publiée.

## Test rapide d'installation et de mise à niveau Windows

Effectuer ce test sur Windows 10/11 x64 ou, de préférence, dans une machine virtuelle jetable. Sauvegarder séparément les données utilisateur avant le test.

1. Installer le MSI publié et lancer Soundswap.
2. Créer au moins un profil audio et modifier une préférence. Vérifier que les deux sont conservés après fermeture et redémarrage de l'application.
3. Vérifier que l'application détecte les périphériques audio de la machine et peut activer un profil.
4. Lorsque une version signée plus récente est disponible, utiliser **Rechercher des mises à jour**. Vérifier que la mise à jour s'installe et que la nouvelle version démarre.
5. Tester également, si nécessaire, la mise à niveau directe par MSI : fermer Soundswap, lancer le MSI plus récent, puis démarrer l'application.
6. Après chaque méthode de mise à niveau, vérifier que la version attendue est affichée et que les profils et préférences existants sont toujours disponibles.
7. Noter la version de Windows, l'ancienne version, la nouvelle version, le chemin d'installation et les éventuelles erreurs. Ne pas déclarer la mise à niveau validée si elle n'a pas été testée sous Windows.

Soundswap stocke sa configuration dans le répertoire de configuration de l'application résolu par Tauri ; le fichier de configuration s'appelle `soundswap_config.json`. Avant un test de mise à niveau, sauvegarder ce fichier ou le répertoire de configuration de l'application qui le contient. Ne pas supprimer ce répertoire lors d'un dépannage habituel de mise à niveau.

## Continuité de la clé de signature et récupération

- Conserver la clé privée updater et son mot de passe uniquement dans les secrets GitHub Actions.
- Conserver une sauvegarde hors ligne sécurisée conformément aux règles de gestion des clés du projet.
- Garder la clé publique de `tauri.conf.json` alignée avec la clé privée utilisée pour signer les releases.
- Ne pas remplacer ni renouveler la clé de signature sans préparation : les installations existantes font confiance à la clé publique configurée et refuseront les mises à jour signées par une clé sans rapport.
- Si la clé privée est perdue ou si la paire publique/privée ne correspond plus, suspendre les publications et résoudre le plan de récupération avant de publier une nouvelle mise à jour.

## Périmètre et limites

- Le workflow de release publie un MSI, sa signature updater et `latest.json` ; il ne publie pas d'installateur NSIS.
- Build & Test compile l'application mais ne génère ni ne conserve un artefact installateur.
- La CI automatisée ne teste pas l'installation, la mise à niveau sur place, les pilotes audio Windows, les notifications ni le parcours updater complet sur une machine utilisateur.
- Une CI réussie est nécessaire, mais ne remplace pas le test rapide Windows décrit ci-dessus.
