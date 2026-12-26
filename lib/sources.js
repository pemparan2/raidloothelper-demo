// Lo que se consulta afuera. No importa los datos del juego, así también lo usa el servidor de la nube sin cargarlos.

/** Error con un mensaje que se le puede mostrar tal cual a quien usa la web. */
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Icono de 56 px por su FileDataID. Es público: no usa las credenciales. */
export const iconUrl = (id) => `https://render.worldofwarcraft.com/forever-us/icons/56/${id}.jpg`;

/** Datos de una página de ranking BiS. */
export const dataUrl = (page) => `https://wowtbc.gg/page-data/warcraftforever/bis-list/${page}/page-data.json`;

export const blizzardUrl = (region, path, namespace) => `https://${region}.api.blizzard.com${path}?namespace=${namespace}-forever-${region}&locale=en_US`;

/** Petición con que se piden permisos a Blizzard: responde { access_token, expires_in }. */
export const tokenRequest = (id, secret) => ['https://oauth.battle.net/token', {
  method: 'POST',
  headers: { authorization: `Basic ${btoa(`${id}:${secret}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
  body: 'grant_type=client_credentials',
}];
