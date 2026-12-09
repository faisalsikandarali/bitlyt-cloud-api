# BitLyt Print - Deployment Guide

## 1. Hostinger Cloud Backend + Frontend

### Database Setup
1. Create MySQL database in Hostinger hPanel
2. Import `backend/sql/mysql_schema.sql` in phpMyAdmin

### Backend Deployment
```bash
cd backend
npm install
npm run build
npm start
```

### Frontend Build
```bash
cd frontend
npm install
npm run build
```

### Environment Variables (.env)
```
CLOUD_PORT=3000
CLOUD_HOST=0.0.0.0
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=your_db_user
MYSQL_PASSWORD=your_db_password
MYSQL_DATABASE=your_db_name
JWT_SECRET=your_random_secret
CORS_ORIGIN=*
SUPER_ADMIN_EMAIL=admin@bitlyt.pk
SUPER_ADMIN_PASSWORD=your_password
CLOUD_API_URL=https://your-domain.com
```

### Verify
- Health: `https://your-domain.com/api/cloud/health`
- Frontend: `https://your-domain.com/`

---

## 2. Desktop App (Electron) - Build & Distribution

### Build Windows Installer
```bash
npm install
npm run dist
```

The `.exe` installer will be in `release/` folder.

### Configure GitHub Auto-Updates
Update `electron-builder.json`:
```json
"publish": [
  {
    "provider": "github",
    "owner": "YOUR_GITHUB_USERNAME",
    "repo": "bitlyt-print"
  }
]
```

### Distribution
1. Upload `.exe` and `latest.yml` to GitHub Releases
2. Users install and the app auto-updates from GitHub

---

## 3. Desktop App - Local Development

### Run Desktop App
```bash
npm install
npm run dev
```

### Generate License Keys
```bash
npm run generate-keys
```

This generates 1000 keys in `storage/key_pool.json`.

---

## Architecture

```
Hostinger (Cloud)
├── Backend API: /api/cloud/*
├── Frontend Web: / (served by backend)
└── Desktop App: Connects to /api/cloud/*

Desktop App (Local)
├── Electron UI: Server dashboard
├── Local Server: Fastify server for printing
├── SQLite: Local database
└── Cloud Sync: Syncs to Hostinger
```
