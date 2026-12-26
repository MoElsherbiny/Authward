import type { Messages } from '../../strings'

/** Spanish wording for sign-in options, confirmations and requests from other programs. */
export const esFlows: Messages = {
  'errors.accessDenied': 'El inicio de sesión se canceló. Inténtalo de nuevo o elige otra forma.',
  'errors.startAgain':
    'Este inicio de sesión tardó demasiado o se abrió en otro navegador. Vuelve a empezar.',
  'errors.providerFailed':
    'Ese servicio no ha podido iniciar tu sesión. Inténtalo de nuevo o elige otra forma.',
  'errors.providerNoEmail':
    'Esa cuenta no ha compartido ningún correo, así que no podemos usarla aquí.',
  'errors.providerOtherEmail': 'Esa cuenta usa un correo distinto de este.',
  'errors.accountNotLinked':
    'Ya tienes una cuenta con este correo. Inicia sesión como lo hacías antes y luego conecta esta en tus ajustes.',
  'errors.accountAlreadyLinked': 'Esa cuenta ya está conectada a otra persona aquí.',
  'errors.ssoNotFound':
    'No hemos encontrado el inicio de sesión único para este correo. Revisa la dirección o pregunta a tu administrador.',
  'errors.ssoEmail': 'El inicio de sesión de tu empresa usó un correo que no está permitido aquí.',
  'errors.phoneNotAllowed': 'No podemos enviar códigos a este número.',
  'errors.confirmIdentity': 'Confirma que eres tú para continuar.',
  'errors.passwordAlreadySet': 'Tu cuenta ya tiene contraseña. Cámbiala en su lugar.',
  'errors.tokenStorage':
    'Este dispositivo no ha podido guardar tu sesión. Pide ayuda al soporte de la app.',
  'errors.invalidUserCode':
    'El código no es correcto o ha caducado. Revisa el que aparece en tu dispositivo.',
  'errors.rateLimitedMinutes':
    'Demasiadas solicitudes. Espera {count} minutos e inténtalo de nuevo.',
  'errors.rateLimitedMinutes_one':
    'Demasiadas solicitudes. Espera {count} minuto e inténtalo de nuevo.',
  'fields.invalidPhone': 'Escribe el número con el prefijo del país, como +1 555 123 4567.',
  'notices.passwordSet': 'Tu contraseña está lista. Ya puedes iniciar sesión con ella.',
  'notices.deleteScheduled':
    'Tu cuenta se eliminará tras un periodo de espera. Inicia sesión antes para conservarla.',
  'labels.retryIn': 'Puedes intentarlo de nuevo en {time}.',
  'labels.or': 'o',
  'labels.emailOrUsername': 'Correo o nombre de usuario',
  'labels.username': 'Nombre de usuario',
  'labels.phone': 'Número de teléfono',
  'labels.workEmail': 'Correo del trabajo',
  'labels.deviceCode': 'Código de tu dispositivo',
  'labels.requestedAt': 'Solicitado a las',
  'labels.ipAddress': 'Desde la dirección',
  'labels.program': 'Por el programa',
  'labels.goesTo': 'Irás a',
  'labels.resource': 'Para usar',
  'labels.vouchedBy': 'Conocida por',
  'actions.continueWith': 'Continuar con {provider}',
  'actions.usePasskey': 'Usar una clave de acceso',
  'actions.useEmailLink': 'Recibir un enlace por correo',
  'actions.useEmailCode': 'Recibir un código por correo',
  'actions.usePhone': 'Recibir un código por SMS',
  'actions.useSso': 'Usar inicio de sesión único',
  'actions.otherOptions': 'Otras formas de iniciar sesión',
  'actions.changePhone': 'Usar otro número',
  'actions.resendVerification': 'Enviar otra vez el correo de verificación',
  'actions.verifyEmail': 'Verificar tu correo',
  'actions.choosePassword': 'Crear una contraseña',
  'actions.tryAgain': 'Intentar de nuevo',
  'actions.confirm': 'Confirmar',
  'actions.sendEmailCode': 'Enviar un código a mi correo',
  'actions.sendTextCode': 'Enviar un código a mi teléfono',
  'actions.allow': 'Permitir',
  'actions.deny': 'No permitir',
  'actions.approveDevice': 'Sí, iniciar sesión',
  'actions.denyDevice': 'No, no he sido yo',
  'actions.stay': 'Mantener la sesión',
  'actions.otherAccount': 'Usar otra cuenta',
  'titles.phoneOtp': 'Inicia sesión con tu teléfono',
  'titles.sso': 'Inicio de sesión único',
  'titles.stepUp': 'Confirma que eres tú',
  'titles.reauthenticate': 'Vuelve a iniciar sesión',
  'titles.setPassword': 'Crea una contraseña',
  'titles.passwordSet': 'Contraseña creada',
  'titles.deletionScheduled': 'Tu cuenta se eliminará',
  'titles.requestFailed': 'No hemos podido cargar esto',
  'titles.requestInvalid': 'Esta solicitud no funciona',
  'titles.consent': '{app} quiere usar tu cuenta',
  'titles.logout': '¿Cerrar sesión?',
  'titles.logoutFrom': '¿Cerrar sesión para {app}?',
  'titles.signedOut': 'Has cerrado sesión',
  'titles.redirecting': 'Te estamos llevando allí…',
  'titles.device': 'Inicia sesión en otro dispositivo',
  'titles.deviceReview': '¿Eres tú?',
  'titles.deviceApproved': 'Tu dispositivo ha iniciado sesión',
  'titles.deviceDenied': 'El inicio de sesión se rechazó',
  'methods.passkey': 'Clave de acceso',
  'hints.passkey': 'Usa la clave de acceso que añadiste a tu cuenta.',
  'hints.phoneOtp': 'Escribe el código que te hemos enviado al teléfono.',
  'hints.sso':
    'Escribe tu correo del trabajo y te llevaremos a la página de inicio de sesión de tu empresa.',
  'hints.stepUp': 'Escribe un código de tu app de autenticación o un código de respaldo.',
  'hints.reauthenticate':
    'Hace tiempo que iniciaste sesión. Vuelve a iniciarla y luego repite esta acción.',
  'hints.setPassword':
    'Añade una contraseña para poder iniciar sesión sin el servicio que has usado hasta ahora.',
  'hints.invitationSignIn':
    'Inicia sesión o crea una cuenta con el correo al que se envió la invitación.',
  'hints.requestInvalid':
    'Puede que haya caducado o que ya se haya usado. Vuelve a la app y empieza de nuevo.',
  'hints.consentScopes': 'Podrá:',
  'hints.consentUnverified':
    'Esta app se añadió aquí por su cuenta y nadie ha comprobado su nombre. Permítela solo si la conoces.',
  'hints.consentOnDevice':
    'La respuesta va a un programa de este dispositivo, y cualquier programa podría pedirlo con este nombre. Permítelo solo si acabas de iniciar esto tú.',
  'hints.logout': 'Se cerrará tu sesión aquí y en las apps que abriste desde aquí.',
  'hints.device': 'Escribe el código que muestra tu dispositivo.',
  'hints.deviceReview':
    '{app} quiere iniciar sesión con tu cuenta. Continúa solo si acabas de iniciar esto tú y tu dispositivo muestra este código.',
  'hints.deviceApproved': 'Puedes volver a tu dispositivo y cerrar esta página.',
  'hints.deviceDenied': 'No se ha iniciado ninguna sesión. Puedes cerrar esta página.',
  'scopes.openid': 'Saber quién eres',
  'scopes.profile': 'Ver tu nombre y tu foto',
  'scopes.email': 'Ver tu correo electrónico',
  'scopes.phone': 'Ver tu número de teléfono',
  'scopes.address': 'Ver tu dirección postal',
  'scopes.offline_access': 'Mantener el acceso cuando no estés',
}
