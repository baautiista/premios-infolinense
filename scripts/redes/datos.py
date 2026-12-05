#!/usr/bin/env python3
"""Convierte la salida de «wrangler d1 execute --json» en DATA.json para render.py.
Ganador: el elegido en el panel; si no hay, el más votado (empate en cabeza → sin ganador)."""
import json, sys
raw = json.load(open(sys.argv[1], encoding="utf-8"))
rows = raw[0]["results"] if isinstance(raw, list) else raw["results"]
site = sys.argv[3] if len(sys.argv) > 3 else "https://premios.infolinense.com"
cats = {}
for r in rows:
    c = cats.setdefault(r["cid"], {"category": {"name": r["cname"], "award_title": r["award_title"], "color": r["color"], "ink": r["ink"]}, "pos": r["cpos"], "winner_id": r["winner_nominee_id"], "co_id": r.get("co_winner_nominee_id"), "ranking": []})
    photo = r["photo_portrait"] or r["photo_square"]
    c["ranking"].append({"id": r["nid"], "name": r["nname"], "subtitle": r["subtitle"], "photo": (site + photo) if photo and photo.startswith("/") else photo, "votes": r["votes"]})
awards = []
notes = []
for c in sorted(cats.values(), key=lambda x: x["pos"]):
    rk = sorted(c["ranking"], key=lambda x: (-x["votes"], x["name"]))
    wi = None
    if c["winner_id"]:
        wi = next((i for i, x in enumerate(rk) if x["id"] == c["winner_id"]), None)
        if wi not in (None, 0):  # el ganador elegido en el panel va primero
            rk.insert(0, rk.pop(wi)); wi = 0
    elif rk and (len(rk) == 1 or rk[0]["votes"] > rk[1]["votes"]) and rk[0]["votes"] > 0:
        wi = 0
    else:
        notes.append(f"Empate o sin votos en {c['category']['name']}: sin imagen de ganador")
    co = next((i for i, x in enumerate(rk) if c.get("co_id") and x["id"] == c["co_id"]), None)
    awards.append({"category": c["category"], "ranking": rk, "winner_index": wi, "co_index": co})
json.dump({"awards": awards}, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False)
print("\n".join(notes) or "Todas las categorías tienen ganador")
