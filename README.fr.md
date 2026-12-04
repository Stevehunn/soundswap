# Soundswap

Soundswap est une application Windows légère permettant de changer rapidement les périphériques audio d'entrée et de sortie par défaut. Elle est développée en Rust avec Tauri 2.

[![Dernière version](https://img.shields.io/github/v/release/Stevehunn/soundswap)](https://github.com/Stevehunn/soundswap/releases/latest)
[![Licence : MIT](https://img.shields.io/badge/Licence-MIT-blue.svg)](LICENSE)

**Dernière version :** [v1.4.0](https://github.com/Stevehunn/soundswap/releases/tag/v1.4.0)  
**Plateforme :** Windows 10 et Windows 11 (x64)

## Fonctionnalités

- Détection des périphériques audio Windows actifs (lecture et enregistrement).
- Changement des périphériques d'entrée et de sortie par défaut.
- Création, modification, activation et suppression de profils audio.
- Attribution d'un raccourci clavier facultatif à chaque profil.
- Configuration de raccourcis globaux pour afficher/masquer la fenêtre et parcourir les profils.
- Accès à l'application depuis la zone de notification Windows.
- Démarrage automatique avec Windows, avec possibilité de démarrer masqué en arrière-plan.
- Interface disponible en français, anglais, espagnol, allemand et italien ; la langue initiale suit celle du système si elle est prise en charge, avec l'anglais comme solution de repli.
- Thèmes sombre, clair et personnalisé.
- Notification dans l'application et son système Windows lors de l'activation d'un profil (si les notifications sont activées).
- Recherche manuelle ou automatique des mises à jour et installation des versions signées depuis l'application.
- Choix du comportement du bouton de fermeture : masquer dans la zone de notification, quitter ou annuler.

## Téléchargement

Téléchargez le dernier installateur MSI signé depuis la page [GitHub Releases](https://github.com/Stevehunn/soundswap/releases/latest).

Chaque publication contient :
- `<app-name>_<version>_x64_en-US.msi` — installateur Windows.
- `<app-name>_<version>_x64_en-US.msi.sig` — signature Minisign utilisée par le programme de mise à jour Tauri.
- `latest.json` — manifeste de mise à jour.

## Développement

### Prérequis

- Windows 10 ou Windows 11 (x64).
- Rust stable installé avec [rustup](https://rustup.rs/).
- Microsoft C++ Build Tools (toolchain MSVC).
- Runtime WebView2.
- Tauri CLI 2.

Installation du CLI Tauri :

```powershell
cargo install tauri-cli --version "^2" --locked
```

Clonez le dépôt et exécutez les commandes depuis sa racine :

```powershell
git clone https://github.com/Stevehunn/soundswap.git
cd soundswap

# Lancer l'application en mode développement
cargo tauri dev

# Vérifier toutes les cibles
cargo check --all-targets

# Exécuter les tests Rust
cargo test --all-targets

# Construire l'application Windows et le MSI
cargo tauri build
```

Le frontend est une interface statique HTML/CSS/JavaScript située dans `src-tauri/frontend`. L'application Tauri et l'intégration Windows se trouvent dans `src-tauri/src` ; les services Rust réutilisables sont dans `src/core`.

## Architecture

- **Rust + Tauri 2** — fenêtre de bureau, commandes, zone de notification, notifications, raccourcis globaux, démarrage automatique et mise à jour.
- **Windows Core Audio / WASAPI** — énumération des périphériques de lecture et de capture.
- **Interface de stratégie Windows via COM** — définition du périphérique par défaut pour les rôles Console, Multimedia et Communications.
- **Serde JSON** — sauvegarde des profils et préférences dans le répertoire de configuration de l'application.
- **Frontend statique** — aucun framework frontend ni étape de compilation Node.js n'est requis actuellement.

### Modules JavaScript du frontend

Le frontend utilise des scripts classiques chargés dans un ordre explicite (ce ne sont pas des modules ES). Conservez cet ordre dans `index.html` : les fonctions partagées d'abord, les modules fonctionnels ensuite et `events.js` en dernier afin d'enregistrer les événements natifs avant de charger l'état de l'application.

| Fichier | Responsabilité |
| --- | --- |
| `i18n.js` | Dictionnaires de traduction français, anglais, espagnol, allemand et italien |
| `js/core.js` | État partagé, recherche des traductions, pont Tauri et messages de statut |
| `js/audio-devices.js` | Détection, actualisation et sélection des périphériques audio |
| `js/theme.js` | Sélection des thèmes, couleurs personnalisées et sauvegarde |
| `js/updater.js` | Recherche et installation des mises à jour signées |
| `js/window.js` | Contrôles de fenêtre, fermeture et navigation |
| `js/shortcuts.js` | Capture et sauvegarde des raccourcis |
| `js/profiles.js` | Affichage, activation et retour visuel des profils |
| `js/profile-editor.js` | Création, modification, suppression des profils et choix des émojis |
| `js/configuration.js` | Préférences de démarrage, langue, version et chargement de la configuration |
| `js/events.js` | Enregistrement des événements natifs et initialisation de l'application |

Tous les scripts partagent le même espace global de la page. Placez les fonctions communes dans `core.js`, respectez l'ordre des dépendances et évitez de définir une fonction partagée dans un module fonctionnel sans rapport avec celle-ci.

### Identifiants des périphériques audio

Les identifiants des périphériques Windows sont opaques. Les profils conservent `AudioDevice.hardware_id`. Ne construisez jamais un identifiant à partir du nom affiché : plusieurs périphériques peuvent porter le même nom.

Le changement du périphérique par défaut utilise l'interface COM `IPolicyConfig` via `com-policy-config`. Cette interface n'est pas un contrat Windows public documenté et peut nécessiter des adaptations lors de futures mises à jour de Windows.

## Builds et publications automatisés

GitHub Actions exécute la compilation et les tests Windows lors des push sur `main` et des pull requests ciblant `main`.

Pour publier une version signée, poussez un tag au format sémantique, par exemple `v1.4.0` :

```bash
git checkout main
git pull origin main
git tag v1.4.0
git push origin v1.4.0
```

Le workflow synchronise les versions Cargo et Tauri à partir du tag, compile le MSI, signe les artefacts de mise à jour, génère `latest.json` et publie les trois fichiers sur GitHub Releases. La cible actuelle est uniquement le MSI Windows x64. Consultez le [guide de publication et de mise à niveau](docs/RELEASING.fr.md) pour la checklist opérateur, la gestion de la clé de signature et les tests Windows.

Le workflow nécessite les secrets suivants dans **Settings → Secrets and variables → Actions** :

- `TAURI_SIGNING_PRIVATE_KEY` — contenu complet de la clé privée Tauri updater.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — mot de passe de la clé, ou secret vide si elle n'a pas de mot de passe.

**Ne commitez, ne publiez et ne partagez jamais la clé privée de signature.** Conservez-en une sauvegarde sécurisée : sa perte empêcherait de signer les futures mises à jour acceptées par les installations existantes.

## Notes de validation

La CI vérifie la compilation Rust et les tests unitaires sur un runner Windows. Elle ne peut pas valider entièrement le comportement avec tous les pilotes audio, raccourcis globaux tiers, paramètres de notification Windows ou configurations de zone de notification. Ces interactions doivent être testées sur une vraie machine Windows 10/11 avant de considérer une publication comme entièrement validée.

## Performances

Consultez [docs/PERFORMANCE.md](docs/PERFORMANCE.md) pour l'audit statique, les limites actuelles et les améliorations proposées par priorité. Aucun chiffre de démarrage, de mémoire ou de fréquence d'images n'est annoncé sans mesure sur une machine Windows de référence.

## Licence

Ce projet est distribué sous licence [MIT](LICENSE).
