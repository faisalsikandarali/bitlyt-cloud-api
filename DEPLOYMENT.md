# BitLyt Print Cloud - Hostinger Deployment Guide

## Prerequisites
- Hostinger account with Node.js hosting
- MySQL database access
- Domain configured

## Step 1: Database Setup

1. **Create MySQL Database**
   - Go to Hostinger hPanel → Databases → MySQL
   - Create a new database (e.g., `bitlyt_print`)
   - Create a database user with password
   - Note down the database name, username, and password

2. **Import Schema**
   - Go to phpMyAdmin
   - Select your database
   - Click "Import" tab
   - Upload `backend/sql/mysql_schema.sql`
   - Click "Go"

   This will create all tables and seed the 3 pricing plans (local, online, multi).

## Step 2: Backend Deployment

1. **Clone Repository**
   ```bash
   git clone https://github.com/faisalsikandarali/bitlyt-cloud-api.git
   cd bitlyt-cloud-api
   ```

2. **Setup Backend**
   ```bash
   cd backend
   npm install
   npm run build
   ```

3. **Configure Environment**
   - Copy `.env.example` to `.env`
   - Fill in your database credentials:
     ```
     CLOUD_PORT=3000
     CLOUD_HOST=0.0.0.0
     MYSQL_HOST=127.0.0.1
     MYSQL_PORT=3306
     MYSQL_USER=your_db_user
     MYSQL_PASSWORD=your_db_password
     MYSQL_DATABASE=your_db_name
     JWT_SECRET=your_random_secret_here
     CORS_ORIGIN=*
     SUPER_ADMIN_EMAIL=admin@bitlyt.pk
     SUPER_ADMIN_PASSWORD=your_secure_password
     CLOUD_API_URL=https://your-domain.com
     ```

4. **Start Backend**
   ```bash
   npm start
   ```
   Or with PM2:
   ```bash
   pm2 start dist/server.js --name bitlyt-cloud
   pm2 save
   pm2 startup
   ```

## Step 3: Frontend Build

The backend automatically serves the frontend. Build it once:

```bash
cd frontend
npm install
npm run build
```

The static files will be in `frontend/out/` and served by the backend.

## Step 4: Hostinger Node.js App Configuration

If using Hostinger's Node.js App manager:

1. **Create Node.js App**
   - Go to hPanel → Hosting → Manage → Node.js
   - Click "Create Application"
   - Root directory: `backend/`
   - Application URL: `your-domain.com`
   - Application mode: `Production`
   - Application startup file: `dist/server.js`
   - Node.js version: `20.x` or higher

2. **Set Environment Variables**
   - In the Node.js App settings, add all environment variables from `.env`

3. **Run Application**
   - Click "Run npm install"
   - Click "Run npm run build"
   - Click "Restart Application"

## Step 5: Verify Deployment

1. **Health Check**
   - Open: `https://your-domain.com/api/cloud/health`
   - Should return: `{"status":"ok","service":"bitlyt-print-cloud",...}`

2. **Frontend**
   - Open: `https://your-domain.com/`
   - Should show the login page

3. **Login**
   - Email: `SUPER_ADMIN_EMAIL` (from .env)
   - Password: `SUPER_ADMIN_PASSWORD` (from .env)

## Troubleshooting

### 503 Service Unavailable
- Check if backend is running: `pm2 list` or check Node.js App status
- Check logs: `pm2 logs bitlyt-cloud` or Node.js App logs
- Verify database connection credentials

### Database Connection Error
- Verify MySQL host, user, password, database name
- Check if database exists in phpMyAdmin
- Verify schema was imported successfully

### Frontend Not Loading
- Check if `frontend/out/` directory exists
- Rebuild frontend: `cd frontend && npm run build`
- Check backend logs for static file serving errors

### CORS Errors
- Set `CORS_ORIGIN=*` in .env for development
- For production, set to your domain: `CORS_ORIGIN=https://your-domain.com`

## Architecture

```
Hostinger (Single Domain)
├── Backend API: /api/cloud/*
├── Frontend Web: / (served by backend from frontend/out)
└── Desktop App: Connects to /api/cloud/*
```

## Security Notes

- Change `JWT_SECRET` to a strong random string
- Change `SUPER_ADMIN_PASSWORD` to a strong password
- Use HTTPS in production
- Regularly update dependencies
- Backup database regularly
