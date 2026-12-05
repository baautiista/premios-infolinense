#!/usr/bin/env python3
"""Genera stories (1080x1920) y posts (1080x1350) de los Premios InfoLinense 2026.

Uso:
  python3 render.py ultimas OUT_DIR
  python3 render.py resultados DATA.json OUT_DIR

DATA.json: {"awards": [{"category": {...}, "ranking": [{"name","subtitle","photo","votes"}], "winner_index": 0|null}]}
"""
import html, json, os, re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SIZES = {"story": (1080, 1920), "post": (1080, 1350)}
LIME = "#C8F031"
NAVY = "#080B8F"
E = html.escape


def slug(s):
    s = s.lower()
    for a, b in zip("áéíóúñü", "aeiounu"):
        s = s.replace(a, b)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def initials(name):
    words = [w for w in re.split(r"[\s—–-]+", re.sub(r"\(.*?\)", "", name)) if w and w[0].isalpha() and w.lower() not in ("de", "del", "la", "las", "los", "el", "y", "con")]
    return ((words[0][0] if words else "") + (words[1][0] if len(words) > 1 else "")).upper()


BASE_CSS = """
@font-face{font-family:Raleway;src:url(raleway-latin-wght.woff) format('woff');font-weight:100 900}
@font-face{font-family:Poppins;src:url(poppins-latin-medium.woff) format('woff');font-weight:500}
@font-face{font-family:Poppins;src:url(poppins-latin-bold.woff) format('woff');font-weight:700}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:WPX;height:HPX;overflow:hidden}
body{font-family:Raleway,sans-serif;color:#fff;background:#0a2a9a url(BG) center/cover no-repeat;position:relative;-webkit-font-smoothing:antialiased}
.wrap{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;text-align:center;padding:PADpx 80px}
.logo{width:LOGOpx}
.kicker{font-family:Poppins;font-weight:700;letter-spacing:.18em;text-transform:uppercase;font-size:30px;color:LIME}
.tag{display:inline-block;font-family:Poppins;font-weight:700;text-transform:uppercase;letter-spacing:.02em;border-radius:22px;padding:12px 34px;font-size:40px}
.title{font-weight:900;letter-spacing:-.02em;line-height:1}
.foot{position:absolute;left:0;right:0;bottom:FOOTpx;display:flex;flex-direction:column;align-items:center;gap:22px}
.url{font-family:Poppins;font-weight:700;font-size:34px;background:LIME;color:NAVY;border-radius:999px;padding:16px 44px}
.info{height:46px;opacity:.95}
.ph{object-fit:cover;background:#ffffff22}
.ini{display:grid;place-items:center;font-weight:900}
"""


def page(w, h, body, story):
    css = (
        BASE_CSS.replace("WPX", f"{w}px").replace("HPX", f"{h}px")
        .replace("BG", "fondo-9x16.jpg" if story else "fondo-4x5.jpg")
        .replace("PAD", "150" if story else "80").replace("LOGO", "560" if story else "430")
        .replace("FOOT", "120" if story else "60").replace("LIME", LIME).replace("NAVY", NAVY)
    )
    return f"<!doctype html><html lang=es><head><meta charset=utf-8><style>{css}</style></head><body>{body}</body></html>"


def photo(n, size, color, radius, ink="#fff", fs=None, h=None):
    h = h or size
    if n.get("photo"):
        return f'<img class="ph" src="{E(n["photo"])}" style="width:{size}px;height:{h}px;border-radius:{radius};" alt="">'
    return f'<div class="ini" style="width:{size}px;height:{h}px;border-radius:{radius};background:{color};color:{ink};font-size:{fs or size//3}px">{E(initials(n["name"]))}</div>'


def footer(url=True):
    return f'<div class="foot">{"<div class=url>premios.infolinense.com</div>" if url else ""}<img class="info" src="infolinense.webp" alt=""></div>'


# ---------------------------------------------------------------- plantillas

def ultimas(kind):
    story = kind == "story"
    big = 150 if story else 118
    body = f"""<div class="wrap">
      <img class="logo" src="logo-premios-infolinense.png" alt="">
      <p class="kicker" style="margin-top:{90 if story else 50}px">Votación popular</p>
      <h1 class="title" style="font-size:{big}px;margin-top:26px">¡Últimas<br>horas para<br><span style="color:{LIME}">votar!</span></h1>
      <p style="font-size:{46 if story else 40}px;font-weight:600;margin-top:{50 if story else 34}px;line-height:1.25">La votación se cierra<br><b style="font-weight:900">hoy a las 23:59 h</b></p>
      <p style="font-size:{36 if story else 32}px;margin-top:{34 if story else 22}px;opacity:.88;line-height:1.3">Elige a tus favoritos en cada categoría.<br>Una papeleta por persona.</p>
    </div>{footer()}"""
    return body


def ganador(a, kind):
    story = kind == "story"
    c = a["category"]; w = a["ranking"][a["winner_index"]]
    co = a["ranking"][a["co_index"]] if a.get("co_index") is not None else None
    ph = 760 if story else 560
    if co:
        half = (ph - 14) // 2
        pics = f'<div style="display:flex;gap:14px">{photo(w, half, c["color"], "30px", c["ink"], 110, round(ph*(0.9 if story else 1.0)))}{photo(co, half, c["color"], "30px", c["ink"], 110, round(ph*(0.9 if story else 1.0)))}</div>'
        w = {**w, "name": f'{w["name"]} y {co["name"]}', "subtitle": "Premio compartido · ex aequo"}
    else:
        pics = photo(w, ph, c['color'], '40px', c['ink'], 200)
    body = f"""<div class="wrap" style="padding-top:{120 if story else 56}px">
      <img class="logo" src="logo-premios-infolinense.png" alt="" style="width:{380 if story else 280}px">
      <div style="margin-top:{46 if story else 26}px"><span class="tag" style="background:{c['color']};color:{c['ink']}">{E(c['name'])}</span></div>
      <p class="title" style="font-size:{58 if story else 48}px;margin-top:18px">{E(c.get('award_title') or c['name'])}</p>
      <div style="position:relative;margin-top:{44 if story else 28}px">
        <div style="padding:14px;border-radius:52px;background:{c['color']};box-shadow:0 40px 80px -30px #000a">{pics}</div>
        <span style="position:absolute;left:50%;bottom:-34px;transform:translateX(-50%);white-space:nowrap" class="url">¡Enhorabuena!</span>
      </div>
      <p class="kicker" style="margin-top:{70 if story else 52}px">Elección del público</p>
      <h1 class="title" style="font-size:{(84 if len(w['name'])<22 else 66 if len(w['name'])<40 else 50) if story else (66 if len(w['name'])<22 else 54 if len(w['name'])<40 else 40)}px;margin-top:14px;max-width:960px">{E(w['name'])}</h1>
      {f'<p style="font-size:{34 if story else 30}px;font-weight:600;opacity:.88;margin-top:14px;max-width:900px">{E(w["subtitle"])}</p>' if w.get('subtitle') and (story or co) else ''}
    </div>{footer(url=story)}"""
    return body


def clasificacion(a, kind):
    story = kind == "story"
    c = a["category"]; r = a["ranking"]
    n = len(r)
    row_h = ((200 if n <= 3 else 150) if n <= 5 else 124) if story else ((150 if n <= 3 else 118) if n <= 5 else 98)
    ph = row_h - 26
    rows = []
    pos = 0; last = None
    for i, x in enumerate(r):
        if x.get("votes") != last:
            pos = i + 1; last = x.get("votes")
        win = i == a["winner_index"] or (a.get("co_index") is not None and i == a["co_index"])
        bg = f"background:{LIME};color:{NAVY}" if win else "background:#ffffff18;color:#fff"
        rows.append(f"""<li style="display:flex;align-items:center;gap:26px;height:{row_h}px;border-radius:{row_h//2}px;padding:0 34px 0 14px;{bg};{'box-shadow:0 20px 50px -20px #000c;' if win else ''}">
          {photo(x, ph, c['color'], '50%', c['ink'], ph//3)}
          <span style="font-family:Poppins;font-weight:700;font-size:{ph*0.5:.0f}px;width:{ph*0.8:.0f}px;text-align:left">{pos}.º</span>
          <span style="flex:1;text-align:left;font-weight:800;font-size:{(40 if story else 34) if len(x['name'])<30 else (33 if story else 28)}px;line-height:1.05">{E(x['name'])}</span>
          <span style="display:flex;flex-direction:column;align-items:flex-end;line-height:1.05">{'<span style="font-family:Poppins;font-weight:700;font-size:20px;letter-spacing:.1em">GANADOR</span>' if win else ''}<span style="font-family:Poppins;font-weight:700;font-size:{30 if story else 26}px">{format(x.get('votes', 0), ',').replace(',', '.')} {'voto' if x.get('votes', 0) == 1 else 'votos'}</span></span>
        </li>""")
    body = f"""<div class="wrap" style="padding-top:{120 if story else 56}px">
      <img class="logo" src="logo-premios-infolinense.png" alt="" style="width:{360 if story else 250}px">
      <div style="margin-top:{44 if story else 22}px"><span class="tag" style="background:{c['color']};color:{c['ink']}">{E(c['name'])}</span></div>
      <p class="title" style="font-size:{60 if story else 46}px;margin-top:16px">Así ha quedado</p>
      <p style="font-size:{34 if story else 28}px;font-weight:600;opacity:.85;margin-top:8px">{E(c.get('award_title') or '')}</p>
      <ol style="list-style:none;width:100%;display:flex;flex-direction:column;gap:{20 if story else 14}px;margin-top:{50 if story else 26}px">{''.join(rows)}</ol>
      <p style="font-size:{30 if story else 24}px;margin-top:{36 if story else 18}px;opacity:.9">¡Enhorabuena a todas las candidaturas!</p>
    </div>{footer(url=story)}"""
    return body


def ganadores(awards, kind):
    story = kind == "story"
    items = []
    for a in awards:
        if a["winner_index"] is None:
            continue
        c = a["category"]; w = a["ranking"][a["winner_index"]]
        if a.get("co_index") is not None:
            w = {**w, "name": f'{w["name"]} y {a["ranking"][a["co_index"]]["name"].split(" (")[0].split(" —")[0]}'}
        if story:
            items.append(f"""<li style="display:flex;flex-direction:column;align-items:center;gap:10px">
              {photo(w, 156, c['color'], '50%', c['ink'], 50)}
              <span class="tag" style="background:{c['color']};color:{c['ink']};font-size:17px;padding:5px 12px;border-radius:9px">{E(c['name'])}</span>
              <span style="font-weight:900;font-size:{25 if len(w['name'])<24 else 20}px;line-height:1.05;max-width:290px">{E(w['name'])}</span></li>""")
        else:
            items.append(f"""<li style="display:flex;flex-direction:column;align-items:center;gap:8px">
              {photo(w, 150, c['color'], '50%', c['ink'], 48)}
              <span class="tag" style="background:{c['color']};color:{c['ink']};font-size:15px;padding:4px 10px;border-radius:8px">{E(c['name'])}</span>
              <span style="font-weight:900;font-size:{21 if len(w['name'])<24 else 18}px;line-height:1.05;max-width:300px">{E(w['name'])}</span></li>""")
    grid = (
        f'<ul style="list-style:none;display:grid;grid-template-columns:repeat(3,1fr);gap:28px 20px;width:100%;margin-top:40px">{"".join(items)}</ul>'
        if story
        else f'<ul style="list-style:none;display:grid;grid-template-columns:repeat(4,1fr);gap:22px 18px;width:100%;margin-top:34px">{"".join(items)}</ul>'
    )
    body = f"""<div class="wrap" style="padding:{110 if story else 50}px {70 if story else 46}px 0">
      <img class="logo" src="logo-premios-infolinense.png" alt="" style="width:{330 if story else 260}px">
      <h1 class="title" style="font-size:{82 if story else 64}px;margin-top:{34 if story else 18}px">Estos son<br>los <span style="color:{LIME}">ganadores</span></h1>
      {grid}
    </div>{footer(url=False) if not story else footer()}"""
    return body


# ---------------------------------------------------------------- render

def render(jobs, out):
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, kind, body in jobs:
            w, h = SIZES[kind]
            pg = b.new_page(viewport={"width": w, "height": h})
            pg.goto((HERE / "_base.html").as_uri())
            pg.set_content(page(w, h, body, kind == "story"), wait_until="networkidle")
            pg.evaluate("document.fonts.ready")
            pg.wait_for_timeout(250)
            pg.screenshot(path=os.path.join(out, f"{name}.png"))
            pg.close()
        b.close()


def main():
    (HERE / "_base.html").write_text("<!doctype html><title>base</title>")
    mode = sys.argv[1]
    jobs = []
    if mode == "ultimas":
        out = sys.argv[2]
        for k in SIZES:
            jobs.append((f"{k}-ultimas-horas-para-votar", k, ultimas(k)))
    else:
        data = json.load(open(sys.argv[2], encoding="utf-8")); out = sys.argv[3]
        awards = data["awards"]
        for k in SIZES:
            jobs.append((f"{k}-00-estos-son-los-ganadores", k, ganadores(awards, k)))
            for i, a in enumerate(awards, 1):
                s = slug(a["category"]["name"])
                if a["winner_index"] is not None:
                    jobs.append((f"{k}-{i:02d}-ganador-{s}", k, ganador(a, k)))
                jobs.append((f"{k}-{i:02d}-clasificacion-{s}", k, clasificacion(a, k)))
    render(jobs, out)
    print(f"{len(jobs)} imágenes en {out}")


if __name__ == "__main__":
    main()
