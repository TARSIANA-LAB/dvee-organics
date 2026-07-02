# Dvee Organics Africa — Backend API

Node.js + Express backend for MPesa payments and SMS confirmations.

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Set up environment variables
```bash
cp .env.example .env
# Open .env and fill in your real keys
```

### 3. For local testing — expose your server with ngrok
```bash
# Install ngrok: https://ngrok.com
ngrok http 3000
# Copy the https URL → paste into .env as MPESA_CALLBACK_URL
```

### 4. Start the server
```bash
npm run dev      # development (auto-restart)
npm start        # production
```

### 5. Test it
```bash
curl http://localhost:3000/
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | Health check |
| POST | `/api/mpesa/stkpush` | Trigger MPesa STK Push |
| POST | `/api/mpesa/callback` | MPesa payment callback (Safaricom calls this) |
| GET | `/api/orders/:orderId` | Check order payment status |
| POST | `/api/sms/send` | Send manual SMS |

## Deployment (Free Options)

### Option A: Render.com (Recommended — Free)
1. Push code to GitHub (make sure .env is in .gitignore)
2. Go to render.com → New Web Service → connect GitHub repo
3. Add environment variables in Render dashboard
4. Deploy → get your public URL
5. Update MPESA_CALLBACK_URL in Render env vars

### Option B: Railway.app
1. railway login
2. railway init
3. railway up
4. Set env vars in Railway dashboard

### Option C: Heroku
1. heroku create dvee-organics-api
2. heroku config:set MPESA_CONSUMER_KEY=xxx ...
3. git push heroku main

## Going LIVE (Production)
1. Change NODE_ENV=production in your env vars
2. Replace MPESA_SHORTCODE with your real Safaricom shortcode
3. Replace MPESA_PASSKEY with your real passkey
4. Change AT_USERNAME from "sandbox" to your real AT username
5. Update MPESA_CALLBACK_URL to your real deployed URL
6. Test with a real KSh 1 transaction first!

## SMS Provider
This uses Africa's Talking (https://africastalking.com)
- Free sandbox for testing
- Production: ~KSh 0.80 per SMS
- Register your sender ID "DveeOrganics" for branded SMS

## Need a database later?
Replace the in-memory `orders` object with MongoDB:
```bash
npm install mongoose
```
Then add MONGODB_URI to your .env and update server.js
