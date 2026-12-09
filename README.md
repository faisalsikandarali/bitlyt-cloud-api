# BitLyt Print Cloud API

SaaS platform for BitLyt Print - Backend API + Admin Dashboard

## Structure

```
├── frontend/      # Next.js frontend (React Admin Dashboard)
│   ├── app/       # Pages (login, dashboard, plans, payments, etc.)
│   ├── public/    # Static assets
│   └── out/       # Build output (static files)
├── backend/       # Fastify backend (Node.js + MySQL)
│   ├── src/       # TypeScript source
│   ├── dist/      # Compiled JavaScript
│   └── sql/       # Database schema
└── package.json   # Root scripts
```

## Development

### Frontend
```bash
cd frontend
npm install
npm run dev
```

### Backend
```bash
cd backend
npm install
npm run dev
```

## Build

### Frontend
```bash
cd frontend
npm run build
```

### Backend
```bash
cd backend
npm run build
```

### Both
```bash
npm run build
```

## Hostinger Deployment

### Setup Steps

1. **Database Setup**
   - Create MySQL database in Hostinger hPanel
   - Import `backend/sql/mysql_schema.sql` in phpMyAdmin

2. **Backend Deployment**
   - Hostinger Node.js App root: `backend/`
   - Entry file: `dist/server.js`
   - Set environment variables in Hostinger panel:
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

3. **Frontend Build**
   ```bash
   cd frontend
   npm install
   npm run build
   ```
   The backend automatically serves frontend from `frontend/out/`

4. **Verify Deployment**
   - Health check: `https://your-domain.com/api/cloud/health`
   - Frontend: `https://your-domain.com/`

## Features

- **Admin Dashboard**: Super admin panel for managing plans, payments, licenses
- **Shop Owner Portal**: Owner dashboard for managing shop, employees, payments
- **Licensing System**: License key management with expiration tracking
- **Payment Integration**: EasyPaisa, JazzCash, Bank Transfer support
- **Anti-Theft Detection**: Monitor unbilled direct OS prints
- **Cloud Sync**: Real-time sync of print jobs and audit logs

## API Endpoints

- `/api/cloud/auth/login` - User authentication
- `/api/cloud/auth/register` - Owner registration
- `/api/cloud/admin/overview` - Admin dashboard stats
- `/api/cloud/plans` - Pricing plans management
- `/api/cloud/payments` - Payment verification
- `/api/cloud/licenses` - License key management
- `/api/cloud/sync/job` - Job sync from desktop app
- `/api/cloud/sync/audit` - Anti-theft audit sync
