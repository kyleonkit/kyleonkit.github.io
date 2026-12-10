"""Email new Run For Covers song requests (run by GitHub Actions every 5 min).

Claims every not-yet-emailed request from Supabase (admin RPC) and sends one
email per request via Gmail SMTP. On a send failure the request is put back
in the queue for the next run. Secrets: R4C_ADMIN_KEY, R4C_SMTP_USER,
R4C_SMTP_PASS, R4C_EMAIL_TO.
"""
import json, os, smtplib, sys, urllib.request
from datetime import datetime, timezone
from email.message import EmailMessage
from zoneinfo import ZoneInfo

URL = "https://yxvotzfcfzbozfzrlxjg.supabase.co/rest/v1/rpc/"
ANON = "sb_publishable_QaSZjJZ3412QsbJBxOvzvQ_6I16aIce"  # public key, same as the website
KEY = os.environ["R4C_ADMIN_KEY"]
USER, PASS = os.environ["R4C_SMTP_USER"], os.environ["R4C_SMTP_PASS"]
TO = os.environ.get("R4C_EMAIL_TO") or USER
ET = ZoneInfo("America/New_York")


def rpc(fn, args):
    req = urllib.request.Request(URL + fn, data=json.dumps(args).encode(), method="POST",
                                 headers={"apikey": ANON, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read() or b"null")


reqs = rpc("admin_claim_requests", {"p_key": KEY}) or []
print(f"{len(reqs)} new request(s)")
if not reqs:
    sys.exit(0)

failed = []
try:
    smtp = smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30)
    smtp.login(USER, PASS)
except Exception as e:
    print("SMTP login failed:", e)
    rpc("admin_unclaim_requests", {"p_key": KEY, "p_ids": [q["id"] for q in reqs]})
    sys.exit(1)

for q in reqs:
    when = datetime.fromisoformat(q["created_at"].replace("Z", "+00:00")).astimezone(ET)
    where = " · ".join(x for x in [q.get("venue"), q.get("location")] if x) or "(no show set)"
    msg = EmailMessage()
    artist = (q.get("artist") or "").strip()
    msg["Subject"] = f"Song request: {q['song']}" + (f" - {artist}" if artist else "")
    msg["From"] = f"Run For Covers Requests <{USER}>"
    msg["To"] = TO
    msg.set_content(
        f"New song request!\n\n"
        f"    {q['song']}\n"
        f"    {('by ' + artist) if artist else '(no artist given)'}\n\n"
        f"Show: {where}{' · ' + q['show_date'] if q.get('show_date') else ''}\n"
        f"Requested: {when:%a %b %d, %I:%M %p} ET\n"
        f"Tapped Follow on Instagram: {'yes' if q.get('followed') else 'no'}\n\n"
        f"Request page: https://kyleonkit.github.io/vote/request.html\n")
    try:
        smtp.send_message(msg)
        print("sent", q["id"])
    except Exception as e:
        print("send failed", q["id"], e)
        failed.append(q["id"])
smtp.quit()
if failed:
    rpc("admin_unclaim_requests", {"p_key": KEY, "p_ids": failed})
    sys.exit(1)
