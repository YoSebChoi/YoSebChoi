"""임신 주수별로 초음파에서 성별을 알게 됐는지(들었다/못 들었다) 블로그 후기로 세어 본다.

검색: '임신 {w}주 성별' 등(12~20주) → 본문에서 '{w}주' 근처의 성별 문장을 찾아
  알게 됨: 성별을 확인했다·알려줬다·아들/딸이래·핑크/파랑 힌트 등
  못 알게 됨: 못 봤다·안 알려줬다·다리를 꼬았다·다음에 보자 등
NIPT(피검사)로 안 경우는 초음파가 아니므로 뺀다. 2024년 3월 이전 글은 '32주 전 성별 고지 금지'(2024.2 헌법불합치)
때문에 기준이 달라서 따로 센다.

data/sex_week.csv : url, postdate, week, result(told/not/unclear), via(direct/hint), era(after2024/before)
원문은 저장하지 않는다.

사용: python sex_week.py collect   # 검색 → 본문 확인 → 판정
      python sex_week.py show      # 주수별 비율
"""
import os
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

from common import DATA, blog_search, canonical_url, parse_post_url, read_csv, strip_tags, write_csv
from fetch_posts import fetch

OUT = os.path.join(DATA, "sex_week.csv")
FIELDS = ["url", "postdate", "week", "result", "via", "era"]
WEEKS = range(12, 21)
TOLD = re.compile(r"(성별|아들|딸|공주|왕자)[^.!?\n]{0,30}(확인했|확인 했|알려\s*주셨|알려\s*줬|알려\s*주심|들었|나왔|확정|이래요|이래\b|이라고|이랍니다|인 것 같|일 것 같|같대|같다고|보였|보인대|보인다고)"
                  r"|(아들|딸)\s*(이래|이라고|이랍니다|확정|인가|일까|같대|같다고)|(핑크|분홍|파랑|하늘색|블루)[^.!?\n]{0,15}(준비|옷|색|힌트)")
NOT = re.compile(r"(성별)[^.!?\n]{0,30}(못\s*봤|못\s*보|안\s*알려|알려\s*주지\s*않|알\s*수\s*없|모르|비밀|다음에|다음\s*진료|안\s*보|숨|가려|꼬|확인\s*못|아직)"
                 r"|(다리를?\s*(꼬|오므|모으)|다리\s*사이를?\s*(안|못)\s*보)")
NIPT = re.compile(r"NIPT|nipt|니프티|니프트|하모니|파노라마|피검사로|유전자\s*검사")
HINT = re.compile(r"핑크|분홍|파랑|하늘색|블루|힌트|돌려\s*말")
QUERIES = []
for w in WEEKS:
    QUERIES += [f"임신 {w}주 성별", f"{w}주 성별 확인", f"{w}주 성별 못봄", f"{w}주 초음파 성별", f"{w}주 성별 안알려줌"]


def text_of(p):
    return " ".join(b[1] if isinstance(b, list) else b for b in p.get("blocks", []) if not isinstance(b, list) or (len(b) > 1 and b[0] == "text"))


def judge(blog, no, postdate, qweek):
    p = fetch(blog, no)
    t = re.sub(r"\s+", " ", p.get("title", "") + " " + text_of(p))
    best = None
    for m in re.finditer(r"(?<!\d)(1[2-9]|20)\s*주", t):
        w = int(m.group(1))
        win = t[max(0, m.start() - 150): m.end() + 250]
        if "성별" not in win and not re.search(r"아들|딸", win):
            continue
        if NIPT.search(win):
            continue
        told, nott = TOLD.search(win), NOT.search(win)
        res = "told" if told and not nott else "not" if nott and not told else "unclear" if told or nott else None
        if res is None:
            continue
        cand = (w == qweek, res != "unclear", w, res, "hint" if res == "told" and HINT.search(win) and not re.search(r"아들|딸", told.group(0)) else "direct")
        if best is None or cand[:2] > best[:2]:
            best = cand
    if not best:
        return None
    era = "after2024" if postdate >= "20240301" else "before"
    return {"week": best[2], "result": best[3], "via": best[4], "era": era}


def collect():
    old = {r["url"]: r for r in read_csv(OUT)}
    cands = {}
    for q in QUERIES:
        qw = int(re.search(r"(\d+)주", q).group(1))
        for start in (1, 101):
            try:
                items = blog_search(q, start=start, display=100).get("items", [])
            except Exception as e:  # noqa: BLE001
                print("검색 실패", q, e)
                break
            for it in items:
                ids = parse_post_url(it.get("link", ""))
                if ids and it.get("postdate", "") >= "20200101":
                    cands.setdefault(canonical_url(*ids), (ids, it.get("postdate", ""), qw))
            if len(items) < 100:
                break
    todo = [(u, v) for u, v in cands.items() if u not in old]
    print("후보", len(cands), "새로 볼 글", len(todo), flush=True)

    def one(x):
        u, (ids, d, qw) = x
        try:
            r = judge(ids[0], ids[1], d, qw)
        except Exception as e:  # noqa: BLE001
            print("판정 실패", u, type(e).__name__, e, flush=True)
            return None
        return {"url": u, "postdate": d, **r} if r else None
    with ThreadPoolExecutor(8) as ex:
        for i, r in enumerate(ex.map(one, todo), 1):
            if r:
                old[r["url"]] = r
            if i % 200 == 0:
                print(f"{i}/{len(todo)}", flush=True)
    write_csv(OUT, sorted(old.values(), key=lambda r: r["postdate"], reverse=True), FIELDS)
    print("저장", len(old))


def wilson(k, n, z=1.96):
    if not n:
        return (0, 0)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * ((p * (1 - p) / n + z * z / (4 * n * n)) ** 0.5) / d
    return (c - h, c + h)


def show():
    rows = read_csv(OUT)
    for era in ("after2024", "before"):
        print(f"== {'2024년 3월 이후 (성별 고지 제한 풀림)' if era == 'after2024' else '2024년 3월 이전'}")
        by = defaultdict(Counter)
        for r in rows:
            if r["era"] == era:
                by[int(r["week"])][r["result"]] += 1
        for w in WEEKS:
            c = by[w]
            n = c["told"] + c["not"]
            lo, hi = wilson(c["told"], n)
            print(f"{w}주: 알게 됨 {c['told']} / 못 알게 됨 {c['not']} (불분명 {c['unclear']}) → "
                  + (f"{c['told'] / n:.0%} (95% {lo:.0%}~{hi:.0%})" if n else "—"))


if __name__ == "__main__":
    {"collect": collect, "show": show}[sys.argv[1]]()
