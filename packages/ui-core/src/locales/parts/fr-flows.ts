import type { Messages } from '../../strings'

/** French wording for sign-in options, confirmations and requests from other programs. */
export const frFlows: Messages = {
  'errors.accessDenied': 'La connexion a été annulée. Réessayez ou choisissez un autre moyen.',
  'errors.startAgain':
    'Cette connexion a pris trop de temps ou a été ouverte dans un autre navigateur. Recommencez.',
  'errors.providerFailed':
    'Ce service n’a pas pu vous connecter. Réessayez ou choisissez un autre moyen.',
  'errors.providerNoEmail':
    'Ce compte n’a pas communiqué d’adresse e-mail, nous ne pouvons donc pas l’utiliser ici.',
  'errors.providerOtherEmail': 'Ce compte utilise une adresse e-mail différente de celle-ci.',
  'errors.accountNotLinked':
    'Vous avez déjà un compte avec cette adresse e-mail. Connectez-vous comme avant, puis associez celui-ci dans vos paramètres.',
  'errors.accountAlreadyLinked': 'Ce compte est déjà associé à une autre personne ici.',
  'errors.ssoNotFound':
    'Nous n’avons pas trouvé d’authentification unique pour cette adresse e-mail. Vérifiez-la ou contactez votre administrateur.',
  'errors.ssoEmail':
    'La connexion de votre entreprise a utilisé une adresse e-mail qui n’est pas autorisée ici.',
  'errors.phoneNotAllowed': 'Nous ne pouvons pas envoyer de codes à ce numéro.',
  'errors.confirmIdentity': 'Confirmez votre identité pour continuer.',
  'errors.passwordAlreadySet': 'Votre compte a déjà un mot de passe. Modifiez-le plutôt.',
  'errors.tokenStorage':
    'Cet appareil n’a pas pu enregistrer votre connexion. Contactez l’assistance de l’application.',
  'errors.invalidUserCode':
    'Ce code est incorrect ou a expiré. Vérifiez celui affiché sur votre appareil.',
  'errors.rateLimitedMinutes': 'Trop de demandes. Patientez {count} minutes, puis réessayez.',
  'errors.rateLimitedMinutes_one': 'Trop de demandes. Patientez {count} minute, puis réessayez.',
  'fields.invalidPhone': 'Saisissez le numéro avec son indicatif de pays, comme +1 555 123 4567.',
  'notices.passwordSet':
    'Votre mot de passe est défini. Vous pouvez maintenant l’utiliser pour vous connecter.',
  'notices.deleteScheduled':
    'Votre compte sera supprimé après un délai d’attente. Connectez-vous avant la fin de ce délai pour le conserver.',
  'labels.retryIn': 'Vous pourrez réessayer dans {time}.',
  'labels.or': 'ou',
  'labels.emailOrUsername': 'E-mail ou nom d’utilisateur',
  'labels.username': 'Nom d’utilisateur',
  'labels.phone': 'Numéro de téléphone',
  'labels.workEmail': 'E-mail professionnel',
  'labels.deviceCode': 'Code affiché sur votre appareil',
  'labels.requestedAt': 'Demandé à',
  'labels.ipAddress': 'Depuis l’adresse',
  'labels.program': 'Par le programme',
  'labels.goesTo': 'Vous irez vers',
  'labels.resource': 'Pour utiliser',
  'labels.vouchedBy': 'Connue via',
  'actions.continueWith': 'Continuer avec {provider}',
  'actions.usePasskey': 'Utiliser une clé d’accès',
  'actions.useEmailLink': 'Recevoir un lien de connexion par e-mail',
  'actions.useEmailCode': 'Recevoir un code par e-mail',
  'actions.usePhone': 'Recevoir un code par SMS',
  'actions.useSso': 'Utiliser l’authentification unique',
  'actions.otherOptions': 'Autres moyens de connexion',
  'actions.changePhone': 'Utiliser un autre numéro',
  'actions.resendVerification': 'Renvoyer l’e-mail de confirmation',
  'actions.verifyEmail': 'Confirmer votre adresse e-mail',
  'actions.choosePassword': 'Définir un mot de passe',
  'actions.tryAgain': 'Réessayer',
  'actions.confirm': 'Confirmer',
  'actions.sendEmailCode': 'Envoyer un code à mon adresse e-mail',
  'actions.sendTextCode': 'Envoyer un code sur mon téléphone',
  'actions.allow': 'Autoriser',
  'actions.deny': 'Ne pas autoriser',
  'actions.approveDevice': 'Oui, connecter cet appareil',
  'actions.denyDevice': 'Non, ce n’était pas moi',
  'actions.stay': 'Garder ma session ouverte',
  'actions.otherAccount': 'Utiliser un autre compte',
  'titles.phoneOtp': 'Connexion par téléphone',
  'titles.sso': 'Authentification unique',
  'titles.stepUp': 'Confirmez votre identité',
  'titles.reauthenticate': 'Reconnectez-vous',
  'titles.setPassword': 'Définissez un mot de passe',
  'titles.passwordSet': 'Mot de passe défini',
  'titles.deletionScheduled': 'Votre compte sera supprimé',
  'titles.requestFailed': 'Le chargement a échoué',
  'titles.requestInvalid': 'Cette demande ne fonctionne pas',
  'titles.consent': '{app} souhaite utiliser votre compte',
  'titles.logout': 'Se déconnecter ?',
  'titles.logoutFrom': 'Se déconnecter pour {app} ?',
  'titles.signedOut': 'Déconnexion réussie',
  'titles.redirecting': 'Redirection en cours…',
  'titles.device': 'Connecter un autre appareil',
  'titles.deviceReview': 'Est-ce bien vous ?',
  'titles.deviceApproved': 'Votre appareil est connecté',
  'titles.deviceDenied': 'La connexion a été refusée',
  'methods.passkey': 'Clé d’accès',
  'hints.passkey': 'Utilisez la clé d’accès que vous avez ajoutée à votre compte.',
  'hints.phoneOtp': 'Saisissez le code que nous avons envoyé sur votre téléphone.',
  'hints.sso':
    'Saisissez votre e-mail professionnel et nous vous dirigerons vers la page de connexion de votre entreprise.',
  'hints.stepUp':
    'Saisissez un code de votre application d’authentification ou un code de secours.',
  'hints.reauthenticate':
    'Votre dernière connexion remonte à un certain temps. Reconnectez-vous, puis recommencez cette action.',
  'hints.setPassword':
    'Ajoutez un mot de passe pour pouvoir vous connecter sans le service utilisé jusqu’ici.',
  'hints.invitationSignIn':
    'Connectez-vous ou créez un compte avec l’adresse e-mail à laquelle l’invitation a été envoyée.',
  'hints.requestInvalid':
    'Elle a peut-être expiré ou déjà été utilisée. Retournez dans l’application et recommencez.',
  'hints.consentScopes': 'Elle pourra :',
  'hints.consentUnverified':
    'Cette application s’est ajoutée elle-même ici et personne n’a vérifié son nom. Ne l’autorisez que si vous la connaissez.',
  'hints.consentOnDevice':
    'La réponse est transmise à un programme sur cet appareil, et n’importe quel programme pourrait faire cette demande sous ce nom. N’autorisez que si vous venez de lancer cette demande vous-même.',
  'hints.logout':
    'Votre session sera fermée ici et dans les applications que vous avez ouvertes d’ici.',
  'hints.device': 'Saisissez le code affiché sur votre appareil.',
  'hints.deviceReview':
    '{app} souhaite se connecter avec votre compte. Ne continuez que si vous venez de lancer cette demande et que votre appareil affiche ce code.',
  'hints.deviceApproved': 'Vous pouvez retourner sur votre appareil et fermer cette page.',
  'hints.deviceDenied': 'Aucun appareil n’a été connecté. Vous pouvez fermer cette page.',
  'scopes.openid': 'Savoir qui vous êtes',
  'scopes.profile': 'Voir votre nom et votre photo',
  'scopes.email': 'Voir votre adresse e-mail',
  'scopes.phone': 'Voir votre numéro de téléphone',
  'scopes.address': 'Voir votre adresse postale',
  'scopes.offline_access': 'Garder l’accès en votre absence',
}
