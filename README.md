# BitLyt Print Cloud

SaaS platform for BitLyt Print - Frontend + Backend

## Structure

```
cloud/
├── frontend/      # Next.js frontend (React)
│   ├── app/       # Pages
│   ├── public/    # Static assets
│   └── out/       # Build output (static files)
├── backend/       # Fastify backend (Node.js)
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

### Backend Deployment
1. Root directory: `backend/`
2. Entry file: `dist/server.js`
3. Environment variables set in Hostinger panel

### Frontend Deployment
For now, frontend is served by the backend via static file serving.
Alternatively, you can deploy frontend separately to Netlify/Vercel.

## Database Schema

Import `backend/sql/mysql_schema.sql` in Hostinger phpMyAdmin.
