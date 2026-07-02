// ============================================================
//  DVEE ORGANICS AFRICA — Backend Server
//  Node.js + Express | MPesa Daraja API | Africa's Talking SMS
// ============================================================

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(express.json());
app.use(cors({ origin: '*' }));

// ── In-memory order store (replace with DB later) ──────────
const orders = {};

// ── Helpers ────────────────────────────────────────────────
function formatPhone(phone) {
  const clean = phone.replace(/\s+/g, '').replace(/[^0-9]/g, '');
  if (clean.startsWith('254')) return clean;
  if (clean.startsWith('0')) return '254' + clean.slice(1);
  return '254' + clean;
}

function getMpesaTimestamp() {
  const n = new Date();
  return n.getFullYear()
    + String(n.getMonth()+1).padStart(2,'0')
    + String(n.getDate()).padStart(2,'0')
    + String(n.getHours()).padStart(2,'0')
    + String(n.getMinutes()).padStart(2,'0')
    + String(n.getSeconds()).padStart(2,'0');
}

function getMpesaPassword(ts) {
  return Buffer.from(process.env.MPESA_SHORTCODE + process.env.MPESA_PASSKEY + ts).toString('base64');
}

function generateOrderId() {
  return 'DVE-' + Date.now().toString(36).toUpperCase().slice(-6);
}

async function getMpesaToken() {
  const auth = Buffer.from(`${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`).toString('base64');
  const url = process.env.NODE_ENV === 'production'
    ? 'https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials'
    : 'https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials';
  const res = await axios.get(url, { headers: { Authorization: `Basic ${auth}` } });
  return res.data.access_token;
}

async function sendSMS(toPhone, message) {
  try {
    const AfricasTalking = require('africastalking');
    const at = AfricasTalking({ username: process.env.AT_USERNAME, apiKey: process.env.AT_API_KEY });
    const result = await at.SMS.send({ to: ['+' + toPhone], message, from: process.env.AT_SENDER_ID || 'DveeOrganics' });
    console.log('📱 SMS sent to', toPhone);
    return result;
  } catch (err) {
    console.error('❌ SMS error:', err.message);
  }
}

async function sendOrderSMS(order) {
  const delivery = order.deliveryMethod === 'pickup'
    ? `Pickup Mtaani: ${order.pickupArea}`
    : `Door Delivery: ${order.doorAddress}, ${order.doorTown}`;
  const items = order.cart.map(c => `${c.name} x${c.qty}`).join(', ');
  const msg = `Hi ${order.customerName}! Your Dvee Organics order #${order.orderId} is CONFIRMED. Items: ${items}. Total: KSh ${order.amount}. ${delivery}. Receipt: ${order.mpesaReceiptNumber}. We'll contact you within 30min. – Dvee Organics Africa 0742643710`;
  return sendSMS(order.customerPhone, msg);
}

async function notifyBusiness(order) {
  const delivery = order.deliveryMethod === 'pickup'
    ? `Pickup: ${order.pickupArea}`
    : `Door: ${order.doorAddress}, ${order.doorTown}`;
  const items = order.cart.map(c => `${c.name} x${c.qty} KSh${c.price*c.qty}`).join(' | ');
  const msg = `NEW ORDER #${order.orderId} | ${order.customerName} | ${order.customerPhone} | Items: ${items} | Total: KSh ${order.amount} | ${delivery} | Receipt: ${order.mpesaReceiptNumber}${order.promoCode ? ' | Promo: '+order.promoCode : ''}`;
  return sendSMS(process.env.BUSINESS_PHONE, msg);
}

// ── Health check ───────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'Dvee Organics Africa API is running', version: '1.0.0' });
});

// ── STK Push ───────────────────────────────────────────────
app.post('/api/mpesa/stkpush', async (req, res) => {
  try {
    const { customerPhone, amount, customerName, deliveryMethod, pickupArea, doorAddress, doorTown, cart, promoCode } = req.body;
    if (!customerPhone || !amount || !customerName || !cart?.length) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }
    const phone = formatPhone(customerPhone);
    const orderId = generateOrderId();
    const ts = getMpesaTimestamp();
    const password = getMpesaPassword(ts);

    orders[orderId] = { orderId, customerName, customerPhone: phone, deliveryMethod, pickupArea: pickupArea||null, doorAddress: doorAddress||null, doorTown: doorTown||null, cart, amount, promoCode: promoCode||null, status: 'pending', createdAt: new Date().toISOString(), mpesaCheckoutId: null };

    const token = await getMpesaToken();
    const stkUrl = process.env.NODE_ENV === 'production'
      ? 'https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest'
      : 'https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest';

    const mpesaRes = await axios.post(stkUrl, {
      BusinessShortCode: process.env.MPESA_SHORTCODE,
      Password: password, Timestamp: ts,
      TransactionType: 'CustomerPayBillOnline',
      Amount: Math.ceil(amount),
      PartyA: phone, PartyB: process.env.MPESA_SHORTCODE, PhoneNumber: phone,
      CallBackURL: process.env.MPESA_CALLBACK_URL,
      AccountReference: orderId,
      TransactionDesc: `Dvee Organics Order ${orderId}`,
    }, { headers: { Authorization: `Bearer ${token}` } });

    orders[orderId].mpesaCheckoutId = mpesaRes.data.CheckoutRequestID;
    console.log(`✅ STK Push | ${orderId} | ${phone} | KSh ${amount}`);

    return res.json({ success: true, orderId, checkoutRequestId: mpesaRes.data.CheckoutRequestID, message: 'MPesa prompt sent' });
  } catch (err) {
    console.error('❌ STK Push error:', err.response?.data || err.message);
    return res.status(500).json({ success: false, message: err.response?.data?.errorMessage || 'MPesa request failed. Try again.' });
  }
});

// ── MPesa Callback (Safaricom calls this) ──────────────────
app.post('/api/mpesa/callback', async (req, res) => {
  try {
    const body = req.body?.Body?.stkCallback;
    if (!body) return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    const { ResultCode, CheckoutRequestID, ResultDesc } = body;
    const order = Object.values(orders).find(o => o.mpesaCheckoutId === CheckoutRequestID);
    if (!order) return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

    if (ResultCode === 0) {
      const items = body.CallbackMetadata?.Item || [];
      const getMeta = name => items.find(i => i.Name === name)?.Value;
      order.status = 'paid';
      order.mpesaReceiptNumber = getMeta('MpesaReceiptNumber');
      order.paidAmount = getMeta('Amount');
      order.paidAt = new Date().toISOString();
      console.log(`✅ PAID | ${order.orderId} | Receipt: ${order.mpesaReceiptNumber} | KSh ${order.paidAmount}`);
      await sendOrderSMS(order);
      await notifyBusiness(order);
    } else {
      order.status = 'failed';
      order.failureReason = ResultDesc;
      console.log(`❌ Payment failed | ${order.orderId} | ${ResultDesc}`);
    }
    return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (err) {
    console.error('❌ Callback error:', err.message);
    return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }
});

// ── Poll order status (frontend calls this) ────────────────
app.get('/api/orders/:orderId', (req, res) => {
  const order = orders[req.params.orderId];
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
  return res.json({ success: true, orderId: order.orderId, status: order.status, customerName: order.customerName, amount: order.amount, mpesaReceiptNumber: order.mpesaReceiptNumber || null });
});

// ── Start ──────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🌿 Dvee Organics Africa API`);
  console.log(`   http://localhost:${PORT}`);
  console.log(`   Mode: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   MPesa: ${process.env.NODE_ENV === 'production' ? 'LIVE 🔴' : 'SANDBOX 🟡'}\n`);
});

module.exports = app;
