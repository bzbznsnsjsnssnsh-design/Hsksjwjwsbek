import re
import os

client_endpoints = set()

def scan_file(filepath):
    with open(filepath, 'r', errors='ignore') as f:
        text = f.read()
    # Matches strings starting with /api/
    matches = re.findall(r'["\'](/api/[a-zA-Z0-9_\-\/]+)', text)
    for m in matches:
        client_endpoints.add(m)

for root, _, files in os.walk('src'):
    for f in files:
        if f.endswith(('.ts', '.tsx', '.js')):
            scan_file(os.path.join(root, f))

router_endpoints = set()

with open('server/novelToMangaRouter.ts', 'r', errors='ignore') as f:
    text = f.read()
    for m in re.finditer(r'novelToMangaRouter\.(?:get|post|put|delete|all)\(\s*(\[[^\]]+\]|["\'][^"\']+["\'])', text):
        arg = m.group(1)
        routes = re.findall(r'["\']([^"\']+)["\']', arg)
        for r in routes:
            prefix = '/api' if not r.startswith('/api') else ''
            router_endpoints.add(prefix + (r if r.startswith('/') else '/' + r))

with open('server.ts', 'r', errors='ignore') as f:
    text = f.read()
    for m in re.finditer(r'app\.(?:get|post|put|delete|all|use)\(\s*["\']([^"\']+)["\']', text):
        r = m.group(1)
        router_endpoints.add(r)

print(f"Total Client endpoints: {len(client_endpoints)}")
print(f"Total Server endpoints: {len(router_endpoints)}")

print("\nChecking all client endpoints:")
for ep in sorted(client_endpoints):
    # check exact or param match
    found = False
    for s in router_endpoints:
        # replace :param with [^/]+
        pattern = '^' + re.sub(r':\w+', '[^/]+', s) + '$'
        pattern = pattern.replace('/*', '.*')
        if re.match(pattern, ep):
            found = True
            break
    if not found:
        print(f"  [UNMATCHED 404/HTML FALLBACK] {ep}")
    else:
        print(f"  [OK] {ep}")
