"""Local revenue automation foundation. No external calls or live publishing."""
import sqlite3
import json
import argparse
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
 id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, channel TEXT NOT NULL,
 payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued',
 attempts INTEGER NOT NULL DEFAULT 0, error TEXT);
CREATE TABLE IF NOT EXISTS costs (
 job_id INTEGER PRIMARY KEY REFERENCES jobs(id), month TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount >= 0));
CREATE TABLE IF NOT EXISTS events (
 id INTEGER PRIMARY KEY, job_id INTEGER, state TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
"""

def connect(path):
    db=sqlite3.connect(path, timeout=30)
    db.row_factory=sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript(SCHEMA)
    return db

def enqueue(db, channel, date, payload):
    key=f"{channel}:{date}"
    with db:
        db.execute("INSERT OR IGNORE INTO jobs(key,channel,payload) VALUES(?,?,?)",
                   (key,channel,json.dumps(payload,ensure_ascii=False)))
        row=db.execute("SELECT id FROM jobs WHERE key=?",(key,)).fetchone()
    return row["id"]

def run_one(db, budget=0, paused=False):
    if type(budget) is not int or budget<0:
        raise ValueError("budget must be a nonnegative integer")
    if paused:
        return None
    db.execute("BEGIN IMMEDIATE")
    try:
        row=db.execute("SELECT * FROM jobs WHERE state='queued' ORDER BY id LIMIT 1").fetchone()
        if row is None:
            db.commit()
            return None
        try:
            p=json.loads(row["payload"])
            if not isinstance(p,dict):
                raise ValueError("payload must be an object")
            cost=p.get("estimated_cost_krw",0)
            rights=p.get("rights",{})
            month=datetime.now(timezone.utc).strftime("%Y-%m")
            spent=db.execute("SELECT COALESCE(SUM(amount),0) FROM costs WHERE month=?",(month,)).fetchone()[0]
            if type(cost) is not int or cost<0:
                state,error="blocked","invalid_cost"
            elif spent+cost>budget:
                state,error="blocked","budget_exceeded"
            elif not isinstance(rights,dict) or not all(rights.get(k) is True for k in ("commercial","edit","redistribution")) or not rights.get("evidence"):
                state,error="blocked","rights_unverified"
            elif p.get("live_publish"):
                state,error="blocked","live_adapter_not_configured"
            else:
                # Dry-run does not incur costs or publish; evidence is not independently verified.
                state,error="dry_run_ready",None
        except (ValueError,TypeError):
            state,error="blocked","invalid_payload"
        db.execute("UPDATE jobs SET state=?,error=?,attempts=attempts+1 WHERE id=?",(state,error,row["id"]))
        db.execute("INSERT INTO events(job_id,state) VALUES(?,?)",(row["id"],state))
        db.commit()
        return {"id":row["id"],"state":state,"error":error}
    except BaseException:
        db.rollback()
        raise

def dashboard(db):
    return {"jobs":{r[0]:r[1] for r in db.execute("SELECT state,COUNT(*) FROM jobs GROUP BY state")},
            "recorded_cost_krw":db.execute("SELECT COALESCE(SUM(amount),0) FROM costs").fetchone()[0],
            "live_publishing":False,"revenue_tracking":"not_configured"}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--db",default="revenue.sqlite")
    parser.add_argument("--budget",type=int,default=0)
    parser.add_argument("--paused",action="store_true")
    parser.add_argument("command",choices=["demo","run","status"])
    args=parser.parse_args()
    db=connect(args.db)
    if args.command=="demo":
        enqueue(db,"fixture-channel",datetime.now(timezone.utc).date().isoformat(),
                {"estimated_cost_krw":0,"rights":{"commercial":True,"edit":True,"redistribution":True,"evidence":"fixture-only"}})
    if args.command in ("demo","run"):
        print(json.dumps(run_one(db,args.budget,args.paused),ensure_ascii=False))
    print(json.dumps(dashboard(db),ensure_ascii=False))
    db.close()

if __name__=="__main__":
    main()
