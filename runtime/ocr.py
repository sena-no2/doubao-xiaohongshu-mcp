#!/usr/bin/env python3
"""Local Chinese OCR for Xiaohongshu images (RapidOCR / ONNXRuntime, CPU)."""
import sys, os, json, time, traceback
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'runtime', 'ocr-libs'))
def main():
    out_path = sys.argv[1]
    images = sys.argv[2:]
    started = time.time()
    try:
        from rapidocr_onnxruntime import RapidOCR
    except Exception as e:
        raise RuntimeError('OCR dependency unavailable: ' + str(e))
    engine = RapidOCR()
    results = []
    for p in images:
        t0 = time.time()
        item = {'file': os.path.basename(p), 'lines': [], 'ok': False, 'elapsed_seconds': 0}
        try:
            raw, elapse = engine(p)
            lines = []
            for r in (raw or []):
                box, text, score = r[0], str(r[1]).strip(), float(r[2])
                if not text:
                    continue
                xs = [float(pt[0]) for pt in box]; ys = [float(pt[1]) for pt in box]
                lines.append({'text': text, 'score': round(score, 3), 'x': int(min(xs)), 'y': int(min(ys))})
            lines.sort(key=lambda z: (z['y'], z['x']))
            item['lines'] = lines
            item['ok'] = True
            item['elapsed_seconds'] = round(time.time() - t0, 2)
        except Exception as e:
            item['error'] = str(e)[:300]
        results.append(item)
        with open(out_path, 'w', encoding='utf-8') as f:
            json.dump({'engine': 'RapidOCR (ONNXRuntime CPU)', 'images': results, 'elapsed_seconds': round(time.time()-started, 2)}, f, ensure_ascii=False, indent=1)
    print('OCR finished: %d images in %.1fs' % (len(results), time.time()-started), flush=True)
if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
