import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

try:  # launched as `backend.server` (the default)
    from backend.clerk_auth import clerk_router
except ModuleNotFoundError:  # launched from inside backend/ as `server`
    from clerk_auth import clerk_router

from routers import akun, kas, master, mutasi, penjualan, stok

# Data lives in Supabase PostgreSQL (see /app/schema.sql); MongoDB is not used by this app.
app = FastAPI(title="Palapa POS")
api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"message": "Palapa POS API"}


for r in (akun.router, master.router, stok.router, mutasi.router, penjualan.router, kas.router):
    api_router.include_router(r)

app.include_router(clerk_router)  # /api/clerk/config and /api/__clerk/*

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')

# Include the router in the main app (must stay last)
app.include_router(api_router)
