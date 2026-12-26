from pathlib import Path
import os
os.chdir(Path(__file__).resolve().parent)
from scipy.optimize import milp, Bounds, LinearConstraint
import numpy as np, csv
def read(name):
 return list(csv.DictReader(open(name+'.csv',encoding='utf-8-sig')))
for r,z in zip(read('inputs'),read('results')):
 assert abs(float(r['capital_INR'])/(float(r['INR_period'])*float(r['periods_per_year']))-float(z['calc_y']))<1e-6
n=0
for r in read('portfolios')+read('challenge'):
 if r['method']=='payback_first':continue
 opts=read('portfolio')[:25 if r['include25']=='True' else 24]
 k=np.array([float(o['kWh_year'] or 0) for o in opts]);a=np.array([float(o['INR_year']) for o in opts]);c=np.array([float(o['cost_INR']) for o in opts])
 if r.get('case','').startswith('item14'):
  a[13]*=float(r['case'].split()[-1]);k[13]*=float(r['case'].split()[-1])
 obj,key={'NPV':(a*(1-1.08**-10)/.08-c,'NPV_INR'),'gross':(a,'gross_INR_y'),'energy':(k,'kWh_y_known')}[r['method']]
 ans=milp(-obj,integrality=np.ones(len(c)),bounds=Bounds(0,1),constraints=LinearConstraint([c,np.ones(len(c))],0,[float(r['limit_INR']),float(r['max_items'])]),options={'mip_rel_gap':0})
 assert abs(ans.fun+float(r[key]))<0.001,(ans,r)
 n+=1
print('validated objectives',n)
