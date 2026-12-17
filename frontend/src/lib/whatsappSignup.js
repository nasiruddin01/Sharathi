import { api } from './api';

let sdkReady = null;

/** Loads Meta's JavaScript SDK once. */
function loadSdk({ appId, graphVersion }) {
  if (!sdkReady) {
    sdkReady = new Promise((resolve, reject) => {
      window.fbAsyncInit = () => {
        window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version: graphVersion });
        resolve(window.FB);
      };
      const script = document.createElement('script');
      script.src = 'https://connect.facebook.net/en_US/sdk.js';
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onerror = () => {
        sdkReady = null;
        reject(new Error('Could not load Meta. Check your connection or ad blocker and try again.'));
      };
      document.body.appendChild(script);
    });
  }
  return sdkReady;
}

/**
 * Runs WhatsApp Embedded Signup in Meta's popup and connects the result to this organization.
 * existingAppNumber: keep using a number that is on the WhatsApp Business app (coexistence).
 */
export async function connectWhatsApp(settings, { existingAppNumber = false } = {}) {
  const FB = await loadSdk(settings);
  let phoneNumberId = null;
  let cancelledAt = null;
  const onMessage = (event) => {
    if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
    try {
      const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (String(data.event).startsWith('FINISH')) phoneNumberId = data.data?.phone_number_id || null;
      if (data.event === 'CANCEL') cancelledAt = data.data?.current_step || 'unknown';
    } catch {
      // Not a signup message.
    }
  };
  window.addEventListener('message', onMessage);

  try {
    const code = await new Promise((resolve, reject) => {
      FB.login(
        (response) => {
          if (response.authResponse?.code) resolve(response.authResponse.code);
          else reject(new Error(cancelledAt ? 'WhatsApp setup was not finished.' : 'WhatsApp login was cancelled.'));
        },
        {
          config_id: settings.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            setup: {},
            sessionInfoVersion: '3',
            ...(existingAppNumber && { featureType: 'whatsapp_business_app_onboarding' }),
          },
        },
      );
    });
    return await api('/api/platforms/whatsapp/embedded-signup', {
      method: 'POST',
      body: { code, ...(phoneNumberId && { phoneNumberId: String(phoneNumberId) }) },
    });
  } finally {
    window.removeEventListener('message', onMessage);
  }
}
