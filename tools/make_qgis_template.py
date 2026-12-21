"""
make_qgis_template.py — config/qgis_template.qgs(QGIS 프로젝트 틀) 다시 만들기

  심볼(주황 원·번호 라벨, AZI로 도는 화살표, 경계 빨간 점선 등)을 고치고 싶을 때 이 파일을 고친 뒤 실행한다.
  실행: "C:\\Program Files\\QGIS x.y.z\\bin\\python-qgis.bat" tools\\make_qgis_template.py
  가짜 좌표(경북 36.0N 128.6E 부근)로 임시 GeoJSON을 만들어 프로젝트를 저장한 뒤,
  좌표계·제목·화면범위를 {{SRS}} {{TITLE}} {{XMIN}} … 자리표시로 바꿔 config/qgis_template.qgs에 쓴다.
  앱(js/export.js)이 내보낼 때 이 자리를 과업 값으로 채운다.
"""
import os, sys, json, re, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d = tempfile.mkdtemp()

# ---- 가짜 자료 (개인 위치가 틀에 남지 않도록) ----
def fc(f): return {"type": "FeatureCollection", "features": f}
def pt(x, y, p): return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [x, y]}, "properties": p}
L0, B0 = 128.6, 36.0
def dump(name, obj): json.dump(obj, open(os.path.join(d, name + '.geojson'), 'w', encoding='utf-8'), ensure_ascii=False)
dump('지점', fc([pt(L0 + i * 0.0003, B0, {"NO": i + 1, "X": 0.0, "Y": 0.0, "ACC": 5, "TIME": "", "ADJ": 0, "MEMO": ""}) for i in range(3)]))
dump('사진방향', fc([pt(L0 + i * 0.0003, B0, {"NO": i + 1, "SUB": "a", "LABEL": f"{i+1}-a", "X": 0.0, "Y": 0.0, "AZI": a, "DIR": "", "REP": r, "SRC": "auto", "FILE": ""}) for i, (a, r) in enumerate([(0, 1), (120, 1), (250, 0)])]))
dump('방재시설', fc([pt(L0 + 0.0003, B0 + 0.0001, {"NO": "2", "TYPE": "MH", "TYPE_KR": "우수맨홀", "X": 0.0, "Y": 0.0, "COND": "양호", "WORK": "", "MGMT": "", "AREA": "", "SPEC": ""})]))
dump('탐문', fc([pt(L0 + 0.0006, B0 + 0.0002, {"NO": 1, "LABEL": "탐1", "X": 0.0, "Y": 0.0, "ACC": 5, "NAME": "김○○", "SEX": "", "AGE": "", "YEARS": "", "PLACE": "", "DMG": 0, "FILE": ""})]))
dump('구역경계', fc([{"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[L0 - 0.0005, B0 + 0.0005], [L0 + 0.001, B0 + 0.0005], [L0 + 0.001, B0 - 0.0005], [L0 - 0.0005, B0 - 0.0005], [L0 - 0.0005, B0 + 0.0005]]]}, "properties": {"NO": 1, "NAME": "경계"}}]))
sys.argv = [sys.argv[0], d]
from qgis.core import *
from qgis.PyQt.QtGui import QColor, QFont
from qgis.PyQt.QtCore import QSize
app = QgsApplication([], False); app.initQgis()
d = os.path.abspath(sys.argv[1])
prj = QgsProject.instance()
prj.setCrs(QgsCoordinateReferenceSystem('EPSG:5187'))
prj.setTitle('현장조사')
def lyr(name):
    l = QgsVectorLayer(os.path.join(d, name + '.geojson'), name, 'ogr'); assert l.isValid(), name; return l
def label(l, field, size=10, color='#000000', buf='#ffffff', place=None, dist=0, expr=False):
    s = QgsPalLayerSettings(); s.fieldName = field; s.isExpression = expr
    t = QgsTextFormat(); f = QFont('Malgun Gothic'); f.setBold(True); t.setFont(f); t.setSize(size); t.setColor(QColor(color))
    b = QgsTextBufferSettings(); b.setEnabled(bool(buf)); b.setSize(1); b.setColor(QColor(buf or '#ffffff')); t.setBuffer(b)
    s.setFormat(t)
    if place is not None: s.placement = place
    s.dist = dist
    l.setLabeling(QgsVectorLayerSimpleLabeling(s)); l.setLabelsEnabled(True)

# 구역경계: 빨간 점선, 채움 없음
b = lyr('구역경계')
from qgis.PyQt.QtCore import Qt
fill = QgsFillSymbol(); fill.changeSymbolLayer(0, QgsSimpleFillSymbolLayer(QColor(0,0,0,0), Qt.BrushStyle.NoBrush, QColor('#e00000'), Qt.PenStyle.DashLine, 0.8))
b.renderer().setSymbol(fill)

# 사진방향: 화살표(원 바깥), AZI 회전(북쪽 기준 시계방향), 대표=빨강, 나머지=파랑
ph = lyr('사진방향')
def arrow(color):
    sym = QgsMarkerSymbol()
    stem = QgsSimpleMarkerSymbolLayer(Qgis.MarkerShape.Line, 5.0); stem.setStrokeColor(QColor(color)); stem.setStrokeWidth(0.7); stem.setOffset(__import__('qgis.PyQt.QtCore',fromlist=['QPointF']).QPointF(0,-5.6))
    head = QgsSimpleMarkerSymbolLayer(Qgis.MarkerShape.Triangle, 2.8); head.setColor(QColor(color)); head.setStrokeColor(QColor('#ffffff')); head.setStrokeWidth(0.2); head.setOffset(__import__('qgis.PyQt.QtCore',fromlist=['QPointF']).QPointF(0,-8.4))
    head.setAngle(0)
    sym.changeSymbolLayer(0, stem); sym.appendSymbolLayer(head)
    sym.setDataDefinedAngle(QgsProperty.fromField('AZI'))
    return sym
cats = [QgsRendererCategory(1, arrow('#d00000'), '대표사진'), QgsRendererCategory(0, arrow('#1565c0'), '기타 사진')]
ph.setRenderer(QgsCategorizedSymbolRenderer('REP', cats))

# 지점: 주황 원 + 가운데 흰 번호
pt = lyr('지점')
ms = QgsMarkerSymbol.createSimple({'name':'circle','color':'#ff7a00','outline_color':'#ffffff','outline_width':'0.5','size':'5.5'})
pt.renderer().setSymbol(ms)
label(pt, 'NO', 9, '#ffffff', '', QgsPalLayerSettings.Placement.OverPoint)

# 방재시설: 초록 네모 + 이름
fc = lyr('방재시설')
fc.renderer().setSymbol(QgsMarkerSymbol.createSimple({'name':'square','color':'#2e7d32','outline_color':'#ffffff','size':'3'}))
label(fc, "concat('(', \"NO\", ') ', \"TYPE_KR\")", 8, '#1b5e20', '#ffffff', QgsPalLayerSettings.Placement.AroundPoint, 2, True)

# 탐문: 파란 네모 + 탐N
iv = lyr('탐문')
iv.renderer().setSymbol(QgsMarkerSymbol.createSimple({'name':'square','color':'#1565c0','outline_color':'#ffffff','size':'4'}))
label(iv, 'LABEL', 8, '#0d47a1', '#ffffff', QgsPalLayerSettings.Placement.AroundPoint, 2)

osm = QgsRasterLayer('type=xyz&url=https://tile.openstreetmap.org/{z}/{x}/{y}.png&zmax=19&zmin=0', 'OpenStreetMap', 'wms')
for l in [osm, b, iv, fc, ph, pt]: prj.addMapLayer(l)
prj.writeEntry('Paths', '/Absolute', False)
ext0 = QgsCoordinateTransform(b.crs(), prj.crs(), prj).transformBoundingBox(b.extent()); ext0.scale(1.5)
prj.viewSettings().setDefaultViewExtent(QgsReferencedRectangle(ext0, prj.crs()))
print(prj.write(os.path.join(d, '현장조사.qgs')))


# ---- 틀로 바꾸기 ----
s=open(os.path.join(d, '현장조사.qgs'),encoding='utf-8').read()
blk=re.compile(r'<spatialrefsys nativeFormat="Wkt">\s*<wkt>PROJCRS\["KGD2002 / East Belt 2010".*?</spatialrefsys>',re.S)
print('srs blocks', len(blk.findall(s)))
s=blk.sub('{{SRS}}',s)
s=re.sub(r'<DefaultViewExtent [^>]*>','<DefaultViewExtent xmax="{{XMAX}}" xmin="{{XMIN}}" ymax="{{YMAX}}" ymin="{{YMIN}}">',s)
s=re.sub(r' saveDateTime="[^"]*" saveUser="[^"]*" saveUserFull="[^"]*"','',s)
s=s.replace('projectname="현장조사"','projectname="{{TITLE}}"').replace('<title>현장조사</title>','<title>{{TITLE}}</title>')
s=re.sub(r'<author>[^<]*</author>','<author></author>',s)
s=re.sub(r'<creation>[^<]*</creation>','<creation></creation>',s)
assert 'saveUser' not in s   # PC 사용자 이름이 남지 않게
open(os.path.join(ROOT, 'config', 'qgis_template.qgs'),'w',encoding='utf-8',newline='\n').write(s)
print(len(s), s.count('{{'))
