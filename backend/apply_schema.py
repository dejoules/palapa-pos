"""Dev helper: apply /app/schema.sql to Supabase via SUPABASE_DB_URL (idempotent)."""
import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")
sql = (Path(__file__).parent.parent / "schema.sql").read_text()
with psycopg.connect(os.environ["SUPABASE_DB_URL"], prepare_threshold=None, autocommit=True) as c:
    c.execute(sql)
    c.execute("notify pgrst, 'reload schema'")
print("schema applied")
