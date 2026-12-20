# Renforcement de sécurité — 20 décembre 2026

Netlify conserve l’interface et Supabase le backend. Les cartes mobiles restent des identifiants ; aucune ouverture de porte n’est ajoutée.

## Protections appliquées

- RLS sur les quatre tables privées wallet_log, qr_jobs, mobile_cards et mobile_requests ; aucun droit direct anon/authenticated.
- Gestion des cartes déplacée du RPC navigateur SECURITY DEFINER vers prime_pass_wallet_manage, SECURITY INVOKER, réservé au serveur. L’identité de l’acteur provient de getUser(), pas du corps de requête. Le RPC contrôle toujours le compte actif et l’entreprise propriétaire.
- Rôle applicatif résolu par un RPC privé de tout accès navigateur. Chaque requête d’administration sur prime-pass et prime-pass-tests exige une session dont les claims vérifiés par Supabase portent aal2. Les données user_metadata ne servent jamais à autoriser.
- Le navigateur propose l’inscription TOTP, puis le contrôle du code à chaque nouvelle session aal1. Une réinitialisation du mot de passe ne dispense pas de MFA. Les comptes entreprise ne sont pas soumis à cette nouvelle obligation.
- Realtime exige aussi aal2 pour les administrateurs et conserve la séparation des entreprises.
- Révocation des droits inutiles sur trois fonctions de trigger et des permissions publiques par défaut pour les futures fonctions du schéma privé.
- Neuf index de clés étrangères et un index de purge des requêtes mobiles.
- CSP, absence de cache des pages, politique de référent no-referrer et restriction caméra/micro/localisation dans Netlify. Les polices Google actuellement utilisées sont autorisées.

## Inscription et récupération MFA

Au prochain accès administrateur, utiliser une application d’authentification personnelle. Ne jamais transmettre le QR de configuration ou les codes à une autre personne. Les tentatives d’inscription non vérifiées peuvent être recommencées ; les facteurs déjà vérifiés sont conservés.

En cas de téléphone perdu : le propriétaire Supabase doit vérifier l’identité du demandeur hors de la session de récupération, puis retirer le facteur perdu via les outils d’administration Supabase. L’utilisateur devra s’inscrire à nouveau avant toute lecture de la console. Ne pas désactiver le contrôle MFA du serveur pour dépanner. Pour un nouvel administrateur, créer un compte nominatif ; ne pas partager le compte principal.

## Réglages d’exploitation restant à finaliser

L’organisation était sur Free lors de la vérification. La protection des mots de passe compromis et les sauvegardes quotidiennes gérées nécessitent un abonnement adapté. Aucun achat ni changement d’offre n’est effectué par ce correctif.

Le tableau de bord Supabase exige une connexion interactive pour les réglages Auth. Après connexion : fixer le minimum serveur à 12 caractères, vérifier TOTP enrollment/verification, fermer les inscriptions Auth libres si seules les créations administratives sont prévues, puis vérifier les flux de connexion, récupération et création entreprise. Le formulaire de récupération exige déjà 12 caractères ; ce contrôle frontal ne remplace pas le réglage serveur.

Vérifier séparément la MFA des comptes de plateforme Supabase, GitHub et Netlify. Le correctif ne peut pas inscrire le téléphone de leur propriétaire.

Prévoir une sauvegarde indépendante chiffrée, une rétention définie, un test de restauration et des alertes d’indisponibilité. Ne pas mettre les sauvegardes contenant des données personnelles dans ce dépôt public. L’activation de sauvegardes gérées n’est pas présumée.

L’avertissement pg_net dans public demeure : l’extension installée n’est pas relocalisable. Ne pas la supprimer/recréer uniquement pour faire disparaître un avertissement, au risque d’interrompre les tâches d’envoi. Les tables métier restent privées.

## Déploiement et vérification

Publier le frontend compatible, appliquer security_hardening.sql via une migration hébergée, puis déployer prime-pass et prime-pass-tests avec le module partagé security.ts. Conserver les autres dépendances serveur et les paramètres verify_jwt existants : les deux handlers vérifient explicitement l’utilisateur et les claims.

Tests : npm test ; npm run typecheck:server ; npm run build. Les fixtures PostgreSQL sont isolées ; aucune notification réelle n’est envoyée par les tests.

Références :
- https://supabase.com/docs/guides/auth/auth-mfa
- https://supabase.com/docs/guides/auth/password-security
- https://supabase.com/docs/guides/platform/backups
