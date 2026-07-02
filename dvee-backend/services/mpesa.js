// ============================================================
//  MPesa Daraja API Service
//  Handles: OAuth token, STK Push, transaction status
// ============================================================
const axios = require('axios');

const SANDBOX_URL = 'https://sandbox.safaricom.co.ke';
const LIVE_URL    = 'https://api.safaricom.co.ke';

function getBaseUrl() {
  return process.env.MPESA_ENV === 'live' ? LIVE_URL : SANDBOX_URL;
}

// ── Step 1: Get OAuth Access Token ───────────────────────────
async function getAccessToken() {
  const key    = process.env.MPESA_CONSUMER_KEY;
  const secret = process.env.MPESA_CONSUMER_SECRET;

  if (!key || !secret) {
    throw new Error('MPesa credentials not configured in .env file');
  }

  const credentials = Buffer.from(`${key}:${secret}`).toString('base64');

  const response = await axios.get(
    `${getBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`,
    {
      headers: { Authorization: `Basic ${credentials}` },
      timeout: 10000,
    }
  );

  return response.data.access_token;
}

// ── Step 2: Generate STK Push Password ───────────────────────
function generatePassword(timestamp) {
  const shortcode = process.env.MPESA_SHORTCODE;
  const passkey   = process.env.MPESA_PASSKEY;
  const raw       = `${shortcode}${passkey}${timestamp}`;
  return Buffer.from(raw).toString('base64');
}

// ── Step 3: Get current timestamp in Daraja format ───────────
function getTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    now.getFullYear().toString() +
    pad(now.getMonth() + 1) +
    pad(now.getDate()) +
    pad(now.getHours()) +
    pad(now.getMinutes()) +
    pad(now.getSeconds())
  );
}

// ── Step 4: Format phone number to 254XXXXXXXXX ──────────────
function formatPhone(phone) {
  const cleaned = phone.replace(/\s+/g, '').replace(/[^0-9]/g, '');
  if (cleaned.startsWith('254')) return cleaned;
  if (cleaned.startsWith('0'))   return '254' + cleaned.slice(1);
  if (cleaned.startsWith('7') || cleaned.startsWith('1')) return '254' + cleaned;
  throw new Error(`Invalid phone number: ${phone}`);
}

// ── Main: Initiate STK Push ───────────────────────────────────
async function initiateStkPush({ phone, amount, orderId, customerName }) {
  try {
    const accessToken = await getAccessToken();
    const timestamp   = getTimestamp();
    const password    = generatePassword(timestamp);
    const formattedPhone = formatPhone(phone);

    // Minimum MPesa amount is 1 KSh
    const mpesaAmount = Math.max(1, Math.round(amount));

    const payload = {
      BusinessShortCode: process.env.MPESA_SHORTCODE,
      Password: password,
      Timestamp: timestamp,
      TransactionType: 'CustomerPayBillOnline',  // or 'CustomerBuyGoodsOnline' for till
      Amount: mpesaAmount,
      PartyA: formattedPhone,              // Customer phone
      PartyB: process.env.MPESA_SHORTCODE, // Business shortcode
      PhoneNumber: formattedPhone,          // Phone to receive STK push
      CallBackURL: process.env.MPESA_CALLBACK_URL,
      AccountReference: `DVEE-${orderId}`,
      TransactionDesc: `Dvee Organics Order ${orderId} - ${customerName}`,
    };

    console.log(`[MPesa] STK Push → ${formattedPhone} | KSh ${mpesaAmount} | Order: ${orderId}`);

    const response = await axios.post(
      `${getBaseUrl()}/mpesa/stkpush/v1/processrequest`,
      payload,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 30000,
      }
    );

    const data = response.data;

    // ResponseCode 0 = success
    if (data.ResponseCode === '0') {
      console.log(`[MPesa] ✅ STK Push sent. CheckoutRequestID: ${data.CheckoutRequestID}`);
      return {
        success: true,
        checkoutRequestId: data.CheckoutRequestID,
        merchantRequestId: data.MerchantRequestID,
        responseCode: data.ResponseCode,
        responseDescription: data.ResponseDescription,
      };
    } else {
      throw new Error(data.ResponseDescription || 'MPesa STK Push failed');
    }

  } catch (error) {
    const msg = error.response?.data?.errorMessage || error.message;
    console.error(`[MPesa] ❌ STK Push failed:`, msg);
    throw new Error(`MPesa error: ${msg}`);
  }
}

// ── Query STK Push Status ─────────────────────────────────────
async function queryStkStatus(checkoutRequestId) {
  try {
    const accessToken = await getAccessToken();
    const timestamp   = getTimestamp();
    const password    = generatePassword(timestamp);

    const response = await axios.post(
      `${getBaseUrl()}/mpesa/stkpushquery/v1/query`,
      {
        BusinessShortCode: process.env.MPESA_SHORTCODE,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      },
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 15000,
      }
    );

    return response.data;
  } catch (error) {
    console.error('[MPesa] Status query failed:', error.message);
    throw error;
  }
}

module.exports = { initiateStkPush, queryStkStatus, formatPhone };
