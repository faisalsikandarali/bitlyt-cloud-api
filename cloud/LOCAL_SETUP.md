# BitLyt Print Cloud - Local Setup Guide

## Prerequisites
- Node.js 20+ installed
- MySQL installed (optional - for full functionality)

## Quick Start

### 1. Install Dependencies

```bash
cd D:/bitlyt_printer-main/bitlyt-printer-cloud

# Install root dependencies
npm install

# Install frontend dependencies
cd frontend
npm install

# Install backend dependencies
cd ../backend
npm install
```

### 2. Build Frontend

```bash
cd frontend
npm run build
```

### 3. Build Backend

```bash
cd backend
npm run build
```

### 4. Configure Environment

The `.env` file is already configured for local development:
- Port: 3000
- Host: 0.0.0.0
- MySQL: localhost (if you have MySQL installed)
- Admin: admin@bitlyt.pk / Faisal786@

### 5. Start Backend Server

```bash
cd backend
npm start
```

Server will start at:
- Local: http://127.0.0.1:3000
- Network: http://192.168.100.20:3000

### 6. Access Frontend

Open browser: http://localhost:3000

Login with:
- Email: admin@bitlyt.pk
- Password: Faisal786@

## MySQL Setup (Optional)

If you want full functionality with database:

### 1. Create Database
```sql
CREATE DATABASE bitlyt_print;
```

### 2. Import Schema
```bash
mysql -u root -p bitlyt_print < backend/sql/mysql_schema.sql
```

### 3. Update .env
Edit `backend/.env`:
```
MYSQL_HOST=localhost
MYSQL_USER=root
MYSQL_PASSWORD=your_password
MYSQL_DATABASE=bitlyt_print
```

## Project Structure

```
bitlyt-printer-cloud/
├── backend/              # Fastify API
│   ├── src/             # TypeScript source
│   ├── dist/            # Compiled JS
│   ├── sql/             # MySQL schema
│   └── .env             # Environment config
├── frontend/            # Next.js Dashboard
│   ├── app/             # Pages
│   ├── out/             # Build output
│   └── public/          # Static assets
└── package.json         # Root scripts
```

## Available Scripts

### Root
```bash
npm run build:frontend    # Build frontend
npm run build:backend     # Build backend
npm run build             # Build both
npm start                 # Start backend
```

### Backend
```bash
cd backend
npm run dev               # Development mode with watch
npm run build             # Build TypeScript
npm start                 # Start production server
```

### Frontend
```bash
cd frontend
npm run dev               # Development server
npm run build             # Build for production
npm start                 # Start production server
```

## Testing Without MySQL

The server will start even without MySQL. Features that work:
- Frontend UI
- API endpoints (except database operations)
- Static file serving

Features that require MySQL:
- User authentication
- Admin dashboard data
- License management
- Payment processing

## Troubleshooting

### Port Already in Use
If port 3000 is busy, change in `backend/.env`:
```
CLOUD_PORT=3001
```

### Frontend Not Loading
Check if `frontend/out/` exists:
```bash
cd frontend
npm run build
```

### Database Connection Error
Install MySQL or update credentials in `backend/.env`.

## Next Steps

1. Test locally with current setup
2. Set up MySQL for full functionality
3. Deploy to Hostinger using DEPLOYMENT.md
4. Push to GitHub for version control
