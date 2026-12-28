import { supabase } from './supabase';

const urlBase64ToUint8Array = (value: string) => {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
};

export async function enableDuoPushNotifications(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Les notifications push ne sont pas disponibles sur cet appareil.');
  }
  if (!('Notification' in window)) {
    throw new Error('Les notifications ne sont pas disponibles sur cet appareil.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Autorisation de notifications refusée.');
  }

  const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (typeof publicKey !== 'string' || publicKey.length === 0) {
    throw new Error('La clé publique VAPID n’est pas configurée.');
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Impossible de lire l’abonnement aux notifications.');
  }

  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  }, { onConflict: 'endpoint' });
  if (error) throw new Error(error.message);
}

export async function notifyDuoLeaveChange(
  action: 'added' | 'removed',
  leaves: Array<{ date: string; type: 'CP' | 'RTT'; days: number; halfDay?: 'morning' | 'afternoon' }>
): Promise<void> {
  const { error } = await supabase.functions.invoke('notify-duo-leave-change', {
    body: { action, leaves },
  });
  if (error) throw new Error(error.message);
}
