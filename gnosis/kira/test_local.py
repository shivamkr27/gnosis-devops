import ast, os
from pathlib import Path
assert os.environ.get('KIRA_OFFLINE')=='1' and not os.getenv('GEMINI_API_KEY')
from streamlit.testing.v1 import AppTest
app=AppTest.from_file('/app/kira.py',default_timeout=80).run()
print('UI exceptions',len(app.exception))
for x in app.exception:print(x.message[:120])
tree=ast.parse(Path('/app/kira.py').read_text())
keep=['detect_anomalies','diagnose_with_kira','prom_query','get_all_metrics','get_k8s_clients','get_pod_health','get_deployments']
import requests,streamlit as st
from kubernetes import client as k8s_client, config as k8s_config
from kubernetes.client.rest import ApiException
from datetime import datetime
K8S_AVAILABLE=True
PROMETHEUS_URL=os.environ['PROMETHEUS_URL']
NAMESPACE='gnosis'
OFFLINE=True
tree.body=[f for f in tree.body if isinstance(f,ast.FunctionDef) and f.name in keep]
for f in tree.body:f.decorator_list=[]
exec(compile(tree,'kira.py','exec'))
pods=get_pod_health()
metrics=get_all_metrics()
print('live',len(pods),len(get_deployments()),len(metrics['cpu_usage']))
assert len(pods)>=11 and len(get_deployments())==10 and metrics['cpu_usage']
fixture=[dict(name='synthetic',phase='Pending',ready=False,reason='ImagePullBackOff')]
alerts=detect_anomalies(fixture,metrics)
assert alerts and 'Image fetch failed' in diagnose_with_kira('check',fixture,metrics,alerts)
print('simulated anomaly and local diagnosis passed')
assert not app.exception
