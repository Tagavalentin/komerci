const isNode = typeof window === 'undefined';

const isClearAccessTokenRequested = () =>
	!isNode && new URLSearchParams(window.location.search).get("clear_access_token") === 'true';

const clearStoredAccessToken = () => {
	window.localStorage.removeItem('base44_access_token');
	window.localStorage.removeItem('token');
}

const getAppParams = () => {
	if (isClearAccessTokenRequested()) {
		clearStoredAccessToken();
	}
	return {
		// Identifiant factice au format Base44 (24 hex) : certaines pages
		// (flux MFA) valident ce format pour construire des URLs /api/apps/<id>/…
		appId: import.meta.env.VITE_BASE44_APP_ID || 'a1b2c3d4e5f60718293a4b5c',
		token: !isNode ? window.localStorage.getItem('token') : null,
		functionsVersion: (!isNode && new URLSearchParams(window.location.search).get("functions_version")?.trim()) || import.meta.env.VITE_BASE44_FUNCTIONS_VERSION,
		appBaseUrl: import.meta.env.VITE_BASE44_APP_BASE_URL,
	}
}


export const appParams = {
	...getAppParams(),
	// Lu dynamiquement : le token peut être posé après le chargement du module
	// (login, callback OAuth Google, échange MFA) — une valeur figée ici
	// donnerait une session invisible pour AuthContext et OAuthConsent.
	get token() {
		return !isNode ? window.localStorage.getItem('token') : null;
	},
}
