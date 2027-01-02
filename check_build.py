import json,sys,time,urllib.request,urllib.error,zipfile,io,os
sys.path.insert(0,"/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response
def api(p):
 req=urllib.request.Request(f"https://api.github.com{p}",headers={"Accept":"application/vnd.github+json"})
 add_surrogate_to_request(req,"custom.github2",allowed_hosts=["api.github.com"])
 with urllib.request.urlopen(req,timeout=120) as r: return read_json_response(r)
for i in range(40):
 runs=api("/repos/nick890113/magic-app-native/actions/runs?per_page=1")["workflow_runs"]
 r=runs[0]; print(r["status"],r["conclusion"],flush=True)
 if r["status"]=="completed": break
 time.sleep(30)
print("run",r["id"],r["conclusion"])
if r["conclusion"]=="success":
 a=api(f"/repos/nick890113/magic-app-native/actions/runs/{r['id']}/artifacts")["artifacts"][0]
 req=urllib.request.Request(a["archive_download_url"],headers={"Accept":"application/vnd.github+json"})
 add_surrogate_to_request(req,"custom.github2",allowed_hosts=["api.github.com"])
 class NoRedir(urllib.request.HTTPRedirectHandler):
  def redirect_request(self,*args,**kw): return None
 try: urllib.request.build_opener(NoRedir()).open(req,timeout=60)
 except urllib.error.HTTPError as e:
  data=urllib.request.urlopen(e.headers["Location"],timeout=180).read()
 z=zipfile.ZipFile(io.BytesIO(data))
 z.extractall(os.path.expanduser("~/workspace/magic-app-native/dist"))
 print("ipa downloaded")
