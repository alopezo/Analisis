"""Resume la evidencia guardada; falla si hay errores de validacion o ejecucion."""
import collections
import hashlib
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / 'reportes'
def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))

validation = read(REPORT / 'validacion-fhir.json')
counts = collections.Counter(i['severity'] for e in validation['entry'] for i in e['resource'].get('issue', []))
motor = read(REPORT / 'resultados-motor.json')
registry = read(REPORT / 'resultados-registro.json')
catalog = read(ROOT / 'guias/alertas-medicamentos/catalogo.json')
assert not counts['error'] and not counts['fatal'], counts
assert motor and all(case['ok'] for case in motor), 'Existen escenarios fallidos'
assert registry['hashes'] == 'coinciden' and registry['install'] == 'ok'
summary = dict(version=catalog['version'], escenarios=dict(total=len(motor), aprobados=sum(c['ok'] for c in motor)),
               validacion=dict(recursos=len(validation['entry']), errores=counts['error'], fatales=counts['fatal'], advertencias=counts['warning'],
                               validator='7.0.9', fhir='4.0.1', ccg='1.0.0', cpg='2.0.0', terminologiaRemota=False, urlsDeEjemploPermitidas=True),
               registro=registry, conformidadCompletaCCG=False,
               sourceExcelSha256=catalog['fuenteSha256'],
               validatorSha256=hashlib.sha256((ROOT / 'tmp/vendor/validator_cli.jar').read_bytes()).hexdigest())
(REPORT / 'resumen.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(summary, ensure_ascii=False, indent=2))
