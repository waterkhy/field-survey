"""
make_qgis_template.py — config/qgis_template.qgs(QGIS 프로젝트 틀) 다시 만들기

  심볼(주황 원·번호 라벨, AZI로 도는 화살표, 경계 빨간 일점쇄선 등)과 삽도 조판 3개(16×23cm, 200dpi)를 고치고 싶을 때 이 파일을 고친 뒤 실행한다.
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

from qgis.PyQt.QtCore import Qt, QPointF
import base64

# ---------------------------------------------------------------
# 지도마다 보이는 레이어 정하기 (@map_id)
#   QGIS 화면(canvas)에는 모두 보이고, 삽도 조판의 지도에는 그 그림에 필요한 것만 보인다.
#   조판 지도 id: 방재시설 / 탐문 / 사진   (테마 대신 식을 써서, 나중에 올린 수치지도는 모든 삽도에 그대로 보임)
#   범례를 그릴 때는 @map_id가 비어 있을 수 있어 coalesce로 처리
# ---------------------------------------------------------------
def show_in(*ids):
    lst = ", ".join("'" + i + "'" for i in ('', 'canvas') + ids)
    return QgsProperty.fromExpression(f"coalesce(@map_id, '') IN ({lst})")
def only_in(*ids):
    lst = ", ".join("'" + i + "'" for i in ids)
    return QgsProperty.fromExpression(f"coalesce(@map_id, '') IN ({lst})")
def not_in(*ids):
    lst = ", ".join("'" + i + "'" for i in ids)
    return QgsProperty.fromExpression(f"coalesce(@map_id, '') NOT IN ({lst})")
def enable_when(sym, prop):
    for i in range(sym.symbolLayerCount()):
        sym.symbolLayer(i).setDataDefinedProperty(QgsSymbolLayer.Property.LayerEnabled, prop)

def font(name='Malgun Gothic', bold=True):
    f = QFont(name); f.setBold(bold); return f
def num_label(l, prop):
    """주황 원 가운데 흰 번호 (보고서 위치도 양식)"""
    s = QgsPalLayerSettings(); s.fieldName = 'NO'
    t = QgsTextFormat(); t.setFont(font()); t.setSize(9); t.setColor(QColor('#ffffff'))
    s.setFormat(t); s.placement = QgsPalLayerSettings.Placement.OverPoint
    s.dataDefinedProperties().setProperty(QgsPalLayerSettings.Property.Show, prop)
    # '7-1'처럼 긴 번호는 글자를 줄임
    s.dataDefinedProperties().setProperty(QgsPalLayerSettings.Property.Size, QgsProperty.fromExpression("if(length(to_string(\"NO\")) > 2, 6.5, 9)"))
    l.setLabeling(QgsVectorLayerSimpleLabeling(s)); l.setLabelsEnabled(True)
def circle(prop):
    sym = QgsMarkerSymbol.createSimple({'name': 'circle', 'color': '#ff8c00', 'outline_color': '#ffffff', 'outline_width': '0.4', 'size': '5.5'})
    enable_when(sym, prop); return sym

# 구역경계(사업지구): 빨간 일점쇄선, 탐문조사위치도(넓은 범위)만 실선
b = lyr('구역경계')
fill = QgsFillSymbol()
dashdot = QgsSimpleLineSymbolLayer(QColor('#ff0000'), 0.6); dashdot.setPenStyle(Qt.PenStyle.DashDotLine)
solid = QgsSimpleLineSymbolLayer(QColor('#ff0000'), 0.7)
fill.changeSymbolLayer(0, dashdot); fill.appendSymbolLayer(solid)
dashdot.setDataDefinedProperty(QgsSymbolLayer.Property.LayerEnabled, not_in('탐문'))
solid.setDataDefinedProperty(QgsSymbolLayer.Property.LayerEnabled, only_in('탐문'))
b.renderer().setSymbol(fill)

# 사진방향: 검은 화살표(번호 원 바깥에서 시작), AZI 회전(진북 기준 시계방향) — 사진촬영위치도에만
ph = lyr('사진방향')
sym = QgsMarkerSymbol()
stem = QgsSimpleMarkerSymbolLayer(Qgis.MarkerShape.Line, 3.4); stem.setStrokeColor(QColor('#000000')); stem.setStrokeWidth(0.35); stem.setOffset(QPointF(0, -4.6))
head = QgsSimpleMarkerSymbolLayer(Qgis.MarkerShape.Triangle, 1.9); head.setColor(QColor('#000000')); head.setStrokeColor(QColor('#000000')); head.setStrokeWidth(0.1); head.setOffset(QPointF(0, -6.4))
sym.changeSymbolLayer(0, stem); sym.appendSymbolLayer(head)
sym.setDataDefinedAngle(QgsProperty.fromField('AZI'))
enable_when(sym, show_in('사진'))
ph.renderer().setSymbol(sym)

# 지점(사진촬영위치), 방재시설, 탐문: 모두 주황 원 + 흰 번호, 각자 자기 삽도에만
pt = lyr('지점'); pt.renderer().setSymbol(circle(show_in('사진'))); num_label(pt, show_in('사진'))
fc = lyr('방재시설'); fc.renderer().setSymbol(circle(show_in('방재시설'))); num_label(fc, show_in('방재시설'))
iv = lyr('탐문'); iv.renderer().setSymbol(circle(show_in('탐문'))); num_label(iv, show_in('탐문'))

osm = QgsRasterLayer('type=xyz&url=https://tile.openstreetmap.org/{z}/{x}/{y}.png&zmax=19&zmin=0', 'OpenStreetMap', 'wms')
for l in [osm, b, iv, fc, ph, pt]: prj.addMapLayer(l)
prj.writeEntry('Paths', '/Absolute', False)
ext0 = QgsCoordinateTransform(b.crs(), prj.crs(), prj).transformBoundingBox(b.extent()); ext0.scale(1.5)
prj.viewSettings().setDefaultViewExtent(QgsReferencedRectangle(ext0, prj.crs()))

# ---------------------------------------------------------------
# 삽도 조판 3개: 16 × 23 cm, 200 dpi (사용자 보고서 위치도 양식)
#   지도는 쪽 전체, 오른쪽 위 방위표, 왼쪽 아래 축척 막대(0·25·50 m), 오른쪽 아래 테두리 범례
#   지도 범위와 축척 막대 간격은 앱이 내보낼 때 과업에 맞게 채운다({{FAC_XMIN}} …)
# ---------------------------------------------------------------
COMPASS = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="-64 -64 128 128">
<g stroke="#000" stroke-width="1.2" stroke-linejoin="round">
<circle r="21" fill="none" stroke-width="1.6"/><circle r="16" fill="none"/>
<g id="d"><polygon points="0,-31 4.5,-4.5 0,0" fill="#000"/><polygon points="0,-31 -4.5,-4.5 0,0" fill="#fff"/></g>
<use href="#d" transform="rotate(45)"/><use href="#d" transform="rotate(135)"/><use href="#d" transform="rotate(225)"/><use href="#d" transform="rotate(315)"/>
<g id="m"><polygon points="0,-48 7.5,-7.5 0,0" fill="#fff"/><polygon points="0,-48 -7.5,-7.5 0,0" fill="#000"/></g>
<use href="#m" transform="rotate(90)"/><use href="#m" transform="rotate(180)"/><use href="#m" transform="rotate(270)"/>
</g>
<g font-family="Times New Roman" font-weight="bold" font-size="17" text-anchor="middle" fill="#000">
<text x="0" y="-50">N</text><text x="0" y="63">S</text><text x="-57" y="6">W</text><text x="57" y="6">E</text></g>
</svg>"""
COMPASS_B64 = 'base64:' + base64.b64encode(COMPASS.encode('utf-8')).decode('ascii')

W, H = 160, 230
def make_layout(name, map_id, legend_label, legend_layer):
    lay = QgsPrintLayout(prj); lay.initializeDefaults(); lay.setName(name)
    lay.pageCollection().page(0).setPageSize(QgsLayoutSize(W, H))
    lay.renderContext().setDpi(200)
    m = QgsLayoutItemMap(lay); m.setId(map_id)
    lay.addLayoutItem(m)
    m.attemptMove(QgsLayoutPoint(0, 0)); m.attemptResize(QgsLayoutSize(W, H))
    m.setCrs(prj.crs()); m.setExtent(QgsRectangle(ext0.center().x() - 80, ext0.center().y() - 115, ext0.center().x() + 80, ext0.center().y() + 115))
    m.setFrameEnabled(False); m.setBackgroundColor(QColor('#ffffff'))
    # 방위표
    pic = QgsLayoutItemPicture(lay); lay.addLayoutItem(pic)
    pic.setPicturePath(COMPASS_B64, Qgis.PictureFormat.SVG)
    pic.attemptMove(QgsLayoutPoint(131.5, 7.5)); pic.attemptResize(QgsLayoutSize(21, 21))
    pic.setId('방위표')
    # 축척 막대 (보고서 양식: 흑백 4칸, 숫자는 0·가운데·끝만)
    #   QGIS 막대는 칸마다 숫자를 붙이므로 같은 길이의 막대 2개를 겹친다.
    #   ① '축척칸': 흑백 4칸(칸 = 간격/2), 숫자는 투명  ② '축척': 선은 투명, 2칸 숫자(0·간격·2×간격 m)만 보임
    def scalebar(item_id, style, segs, units, text_color, line_alpha=255):
        sb = QgsLayoutItemScaleBar(lay); lay.addLayoutItem(sb)
        sb.setStyle(style); sb.setLinkedMap(m)
        sb.setUnits(Qgis.DistanceUnit.Meters); sb.setUnitLabel('m'); sb.setMapUnitsPerScaleBarUnit(1)
        sb.setSegmentSizeMode(Qgis.ScaleBarSegmentSizeMode.Fixed); sb.setUnitsPerSegment(units)
        sb.setNumberOfSegments(segs); sb.setNumberOfSegmentsLeft(0)
        sb.setHeight(3.2); sb.setLabelBarSpace(1.2); sb.setBoxContentSpace(0)
        tf = QgsTextFormat(); tf.setFont(font('Arial', False)); tf.setSize(12); tf.setColor(QColor('#000000'))
        if text_color is None: tf.setOpacity(0)   # 숫자 숨김
        sb.setTextFormat(tf)
        if line_alpha == 0:
            ls = QgsLineSymbol.createSimple({'line_color': '0,0,0,0', 'line_width': '0'})
            sb.setLineSymbol(ls); sb.setDivisionLineSymbol(ls.clone()); sb.setSubdivisionLineSymbol(ls.clone())
        sb.setFrameEnabled(False); sb.setBackgroundEnabled(False)
        sb.setId(item_id); sb.attemptMove(QgsLayoutPoint(10.5, 209.5))
        return sb
    scalebar('축척칸', 'Single Box', 4, 12.5, None)
    scalebar('축척', 'Line Ticks Up', 2, 25, '#000000', 0)
    # 범례: 흰 바탕 검은 테두리, 제목 없음, 사업지구 + 해당 위치
    lg = QgsLayoutItemLegend(lay); lay.addLayoutItem(lg)
    lg.setLinkedMap(m); lg.setSyncMode(Qgis.LegendSyncMode.Manual); lg.setTitle('')
    root = lg.model().rootGroup(); root.removeAllChildren()
    n1 = root.addLayer(b); n1.setName('사업지구'); n1.setCustomProperty('legend/title-label', '사업지구')
    n2 = root.addLayer(legend_layer); n2.setName(legend_label); n2.setCustomProperty('legend/title-label', legend_label)
    for n in (n1, n2): QgsLegendRenderer.setNodeLegendStyle(n, QgsLegendStyle.Style.Hidden)
    # 사업지구는 선 모양으로 (기본 사각형 대신)
    n1.setPatchShape(QgsLegendPatchShape(Qgis.SymbolType.Fill, QgsGeometry.fromWkt('Polygon((0 0.5, 1 0.5, 1 0.5, 0 0.5))'), False))
    st = QgsTextFormat(); st.setFont(font()); st.setSize(11); st.setColor(QColor('#000000'))
    lg.rstyle(QgsLegendStyle.Style.SymbolLabel).setTextFormat(st)
    lg.rstyle(QgsLegendStyle.Style.Symbol).setMargin(QgsLegendStyle.Side.Top, 1.0)
    lg.setSymbolWidth(7); lg.setSymbolHeight(4); lg.setBoxSpace(1.8); lg.setColumnSpace(3)
    lg.setFrameEnabled(True); lg.setFrameStrokeWidth(QgsLayoutMeasurement(0.5)); lg.setFrameStrokeColor(QColor('#000000'))
    lg.setBackgroundEnabled(True); lg.setBackgroundColor(QColor('#ffffff'))
    lg.setResizeToContents(True); lg.setId('범례')
    lg.adjustBoxSize()
    lg.setReferencePoint(QgsLayoutItem.ReferencePoint.LowerRight); lg.attemptMove(QgsLayoutPoint(149.5, 220.5))
    prj.layoutManager().addLayout(lay)
    return lay

make_layout('방재시설위치도', '방재시설', '방재시설위치', fc)
make_layout('탐문조사위치도', '탐문', '탐문조사위치', iv)
make_layout('사진촬영위치도', '사진', '사진촬영위치', pt)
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
# 조판별 지도 범위와 축척 막대 간격 → {{FAC_XMIN}}, {{FAC_SEG}} …
for lname, key in (('방재시설위치도', 'FAC'), ('탐문조사위치도', 'IV'), ('사진촬영위치도', 'PH')):
    i = s.index(f'name="{lname}"'); i0 = s.rindex('<Layout ', 0, i); i1 = s.index('</Layout>', i)
    blk = s[i0:i1]
    blk, n = re.subn(r'<Extent [^>]*/>', f'<Extent xmax="{{{{{key}_XMAX}}}}" xmin="{{{{{key}_XMIN}}}}" ymax="{{{{{key}_YMAX}}}}" ymin="{{{{{key}_YMIN}}}}"/>', blk)
    assert n == 1, (lname, n)
    def seg_ph(tag, ph):
        t2, k = re.subn(r'numUnitsPerSegment="[^"]*"', f'numUnitsPerSegment="{{{{{ph}}}}}"', tag); assert k == 1; return t2
    tags = [mm for mm in re.finditer(r'<LayoutItem [^>]*numUnitsPerSegment[^>]*>', blk)]
    assert len(tags) == 2, (lname, len(tags))
    for mm in reversed(tags):
        ph = f'{key}_SEGH' if 'id="축척칸"' in mm.group(0) else f'{key}_SEG'
        blk = blk[:mm.start()] + seg_ph(mm.group(0), ph) + blk[mm.end():]
    s = s[:i0] + blk + s[i1:]
assert 'saveUser' not in s   # PC 사용자 이름이 남지 않게
open(os.path.join(ROOT, 'config', 'qgis_template.qgs'),'w',encoding='utf-8',newline='\n').write(s)
print(len(s), s.count('{{'))
