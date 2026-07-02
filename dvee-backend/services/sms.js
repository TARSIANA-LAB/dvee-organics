// ============================================================
//  Africa's Talking SMS Service
//  Sends order confirmations, delivery updates
// ============================================================
const AfricasTalking = require('africastalking');

let atClient = null;
let smsClient = null;

function getClient() {
  if (!smsClient) {
    const username = process.env.AT_USERNAME;
    const apiKey   = process.env.AT_API_KEY;

    if (!username || !apiKey) {
      throw new Error("Africa's Talking credentials not configured in .env");
    }

    atClient  = AfricasTalking({ username, apiKey });
    smsClient = atClient.SMS;
  }
  return smsClient;
}

// ── Format phone for AT ───────────────────────────────────────
function formatPhone(phone) {
  const cleaned = phone.replace(/\s+/g, '').replace(/[^0-9+]/g, '');
  if (cleaned.startsWith('+254')) return cleaned;
  if (cleaned.startsWith('254'))  return '+' + cleaned;
  if (cleaned.startsWith('0'))    return '+254' + cleaned.slice(1);
  return '+254' + cleaned;
}

// ── Send SMS ──────────────────────────────────────────────────
async function sendSMS(phone, message) {
  try {
    const sms = getClient();
    const formattedPhone = formatPhone(phone);

    const options = {
      to: [formattedPhone],
      message,
    };

    // Add sender ID if configured
    if (process.env.AT_SENDER_ID) {
      options.from = process.env.AT_SENDER_ID;
    }

    console.log(`[SMS] Sending to ${formattedPhone}: "${message.substring(0, 50)}..."`);

    const result = await sms.send(options);
    const recipient = result.SMSMessageData?.Recipients?.[0];

    if (recipient?.status === 'Success') {
      console.log(`[SMS] ✅ Delivered to ${formattedPhone}`);
      return { success: true, messageId: recipient.messageId };
    } else {
      const status = recipient?.status || 'Unknown status';
      console.warn(`[SMS] ⚠️ ${formattedPhone}: ${status}`);
      return { success: false, error: status };
    }
  } catch (error) {
    console.error('[SMS] ❌ Failed:', error.message);
    return { success: false, error: error.message };
  }
}

// ── Pre-built message templates ───────────────────────────────
const templates = {

  orderConfirmed: (order) => {
    const items = order.cart.map(i => `${i.qty}x ${i.name}`).join(', ');
    const delivery = order.deliveryMethod === 'pickup'
      ? `Pickup Mtaani - ${order.pickupArea}`
      : `Door Delivery to ${order.doorAddress}, ${order.doorTown}`;

    return `Hi ${order.customerName}! 🌿 Your Dvee Organics order is CONFIRMED!

Order: ${items}
Total: KSh ${order.totalAmount.toLocaleString()}
Delivery: ${delivery}
Order ID: #${order.orderId}

We'll contact you within 30min. Thank you! 
- Dvee Organics Africa 📞 0742643710`;
  },

  paymentReceived: (order) =>
    `✅ Payment received! KSh ${order.totalAmount} for Dvee Organics Order #${order.orderId}. Your order is being processed. We'll call you shortly for delivery details. - Dvee Organics 0742643710`,

  orderDispatched: (order) =>
    `📦 Your Dvee Organics order #${order.orderId} has been dispatched! ${
      order.deliveryMethod === 'pickup'
        ? `Pick it up at ${order.pickupArea} Pickup Mtaani. Our agent will call you.`
        : `Expect delivery to ${order.doorAddress} within 24hrs.`
    } Questions? Call 0742643710`,

  orderDelivered: (order) =>
    `✅ Your Dvee Organics order #${order.orderId} has been delivered! We hope you love your products. Tag us on social media with your glow-up! 🌟 - Dvee Organics Africa`,

  consultationBooked: (name, phone) =>
    `Hi ${name}! 🌿 Your Dvee Organics skin consultation is booked. We'll contact you on ${phone} to confirm your appointment time. Questions? WhatsApp 0742643710. - Dvee Organics Africa`,

  businessNotification: (order) => {
    const items = order.cart.map(i => `${i.qty}x ${i.name} (KSh ${i.unitPrice*i.qty})`).join('\n');
    return `🛒 NEW ORDER #${order.orderId}
Customer: ${order.customerName}
Phone: ${order.customerPhone}
Items:\n${items}
Total: KSh ${order.totalAmount}
Delivery: ${order.deliveryMethod === 'pickup' ? `Pickup - ${order.pickupArea}` : `Door - ${order.doorAddress}, ${order.doorTown}`}
${order.notes ? 'Notes: ' + order.notes : ''}`;
  },
};

module.exports = { sendSMS, templates, formatPhone };
