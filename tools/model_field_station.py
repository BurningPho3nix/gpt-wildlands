"""Build the field station mesh kit. Run with blender -b -P tools/model_field_station.py."""
from pathlib import Path
from math import cos, sin, pi
import random

import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
palette = {
    "cedar": "925636", "endgrain": "BF8350", "timber": "513729", "shadow": "302B29",
    "zinc": "476869", "seam": "678886", "paint": "BA472C", "linen": "E1C895",
    "amber": "F3A338", "iron": "384448", "pine": "234D43", "needles": "326354",
    "tips": "48745C", "slate": "6F797D", "granite": "91908A", "lichen": "899074",
    "hide": "A46139", "chest": "D3A370", "hoof": "453B31", "boar": "675347",
    "bristle": "493F38", "hare": "AD9274", "eye": "211F1D", "ear": "BF8871",
}
materials = {}
for name, color in palette.items():
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = tuple((int(color[i:i+2], 16) / 255) ** 2.2 for i in (0, 2, 4)) + (1,)
    materials[name] = mat


class Part:
    def __init__(self, name):
        self.name = name
        self.vertices, self.faces, self.colors = [], [], []

    def solid(self, verts, faces, colors):
        base = len(self.vertices)
        self.vertices.extend((x, -z, y) for x, y, z in verts)
        for i, face in enumerate(faces):
            self.faces.append(tuple(base + j for j in face))
            self.colors.append(colors if isinstance(colors, str) else colors[i % len(colors)])

    def rings(self, rings, color):
        n = len(rings[0])
        faces = [tuple(reversed(range(n)))]
        for k in range(len(rings)-1):
            for j in range(n):
                a, b = k*n+j, k*n+(j+1)%n
                faces.append((a, b, b+n, a+n))
        faces.append(tuple(range((len(rings)-1)*n, len(rings)*n)))
        self.solid([v for ring in rings for v in ring], faces, color)

    def beam(self, start, end, width, depth, color):
        a, b = Vector(start), Vector(end)
        axis = (b-a).normalized()
        guide = Vector((0, 1, 0)) if abs(axis.y) < .95 else Vector((0, 0, 1))
        u = axis.cross(guide).normalized() * width/2
        v = axis.cross(u).normalized() * depth/2
        self.rings([[p+u+v, p-u+v, p-u-v, p+u-v] for p in (a, b)], color)

    def tube(self, path, radii, color, sides=7):
        tangent = (Vector(path[-1])-Vector(path[0])).normalized()
        guide = Vector((0, 1, 0)) if abs(tangent.y) < .9 else Vector((1, 0, 0))
        u = tangent.cross(guide).normalized()
        v = tangent.cross(u).normalized()
        self.rings([[Vector(p) + (u*cos(i*2*pi/sides)+v*sin(i*2*pi/sides))*r
                     for i in range(sides)] for p, r in zip(path, radii)], color)

    def loft(self, sections, color, sides=10):
        # Longitudinal anatomical cross sections (x, center height, depth radius, height radius).
        self.rings([[(x, y+ry*cos(i*2*pi/sides), rz*sin(i*2*pi/sides))
                     for i in range(sides)] for x, y, rz, ry in sections], color)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        slots = list(dict.fromkeys(self.colors))
        for name in slots:
            mesh.materials.append(materials[name])
        for polygon, color in zip(mesh.polygons, self.colors):
            polygon.material_index = slots.index(color)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj


def lodge():
    p = Part("lodge")
    for side in (-1, 1):
        x = 4 * side
        for course in range(6):
            y = .13+course*.29
            p.tube([(x,y,-4.8),(x,y,4.8)], [.19,.19], ["endgrain","cedar","timber","cedar"])
        p.beam((x,1.65,-5.45),(x,1.65,5.45),.32,.32,"endgrain")
        # Folded metal roof with standing seams and exposed end rafters.
        for i in range(18):
            z = -5.1+i*.6
            p.beam((x*1.12,1.46,z),(0,5.35,z), .61,.15, "seam" if i%6==0 else "zinc")
            p.beam((x*1.12,1.54,z-.29),(0,5.43,z-.29), .045,.065,"seam")
        for z in (-5.48, -4.7, 1, 4.7, 5.48):
            p.beam((x*1.12,1.43,z),(0,5.35,z),.20,.25,"endgrain")
        for z in (-4.6, 4.6):
            p.beam((x,0,z),(x,1.8,z),.34,.34,"timber")
            p.beam((x,1.65,z),(side*1.38,1.65,z),.26,.25,"cedar")
            p.beam((side*1.38,0,z),(side*1.38,3.95,z),.22,.23,"endgrain")
            p.beam((side*1.38,2.7,z),(side*3.2,1.65,z),.15,.15,"cedar")
    p.beam((0,5.35,-5.6),(0,5.35,5.6),.28,.23,"iron")
    p.finish()


def tower():
    p = Part("lookout")
    h = 4.35
    for x in (-2,2):
        for z in (-2,2):
            p.beam((x*1.18,-.75,z*1.18),(x,h+2.4,z),.29,.29,"cedar")
        p.beam((x*1.15,.25,-2.28),(x,4.1,2),.18,.18,"endgrain")
        p.beam((x*1.15,.25,2.28),(x,4.1,-2),.18,.18,"endgrain")
        p.beam((x,h+1,-2),(x,h+1,2),.12,.16,"paint")
    for z in (-2,2):
        p.beam((-2,h-.2,z),(2,h-.2,z),.35,.35,"timber")
        p.beam((-2.5,h+2.3,z*1.24),(2.5,h+2.3,z*1.24),.15,.18,"cedar")
        if z < 0:
            p.beam((-2,h+1,z),(2,h+1,z),.12,.16,"paint")
    for i in range(13):
        x = -2.1+i*.35
        p.beam((x,h-.1,-2.35),(x,h-.1,2.35),.345,.20,"cedar" if i%3 else "endgrain")
    for i in range(19):
        y = h*(i+1)/20
        z = 2.35+(19-i)*.34
        p.beam((-.98,y-.10,z),(.98,y-.10,z),.35,.20,"endgrain")
    for x in (-1.05,1.05):
        p.beam((x,-.1,9.1),(x,h-.2,2.35),.19,.28,"timber")
        p.beam((x,.92,8.98),(x,h+.92,2.35),.09,.12,"paint")
        for k in (1,6,12,18):
            y, z = h*k/20, 2.35+(20-k)*.34
            p.beam((x,y-.1,z),(x,y+.95,z),.11,.11,"cedar")
    for s in (-1,1):
        p.beam((s*2.85,h+2.15,0),(0,h+3.35,0),5.6,.17,"zinc")
        p.beam((s*2.85,h+2.12,2.8),(0,h+3.32,2.8),.13,.22,"linen")
    p.tube([(0,h+3.3,0),(0,h+5.3,0)],[.075,.045],"iron")
    p.solid([(0,h+5.26,0),(.76,h+5.18,0),(1.65,h+4.96,-.22),(.82,h+4.78,0),(0,h+4.74,0)],
            [(0,1,3,4),(1,2,3)],["paint","amber"])
    p.finish()


def vegetation():
    for variant in range(2):
        rng = random.Random(44+variant)
        p = Part("fir"+str(variant))
        p.tube([(0,-.25,0),(.09,2,0),(-.06,5,.03),(0,7,0)], [.37,.23,.12,.025],"timber",9)
        for tier in range(6):
            y = 1.6 + .91*tier
            radius = (2.05-tier*.28)*(1 if variant==0 else .86)
            rings = [[],[],[]]
            n = 18
            for j in range(n):
                a = 2*pi*j/n+tier*.67
                r = radius * (rng.uniform(.92,1.13) if j%2 else rng.uniform(.60,.82))
                for ring, scale, dy in zip(rings,[1,.68,.025],[0,.64,1.73]):
                    ring.append((cos(a)*r*scale,y+dy+(.25 if j%2==0 else 0),sin(a)*r*scale))
            p.rings(rings,["pine","needles","pine","tips","needles"])
        p.finish()
    p = Part("boulder")
    rng = random.Random(91)
    p.rings([[(cos(j*2*pi/9+.19*k)*r*rng.uniform(.81,1.1)+k*.09,
               y+rng.uniform(-.08,.08),sin(j*2*pi/9+.19*k)*r*.82)
              for j in range(9)] for k,(y,r) in enumerate([(-.35,.71),(.14,1.13),(.65,.89),(.97,.38)])],
            ["slate","slate","granite","lichen","granite"])
    p.finish()


def wildlife(name, body, neck, head, legs, fur):
    p = Part(name)
    p.loft(body, fur)
    p.loft(neck, fur)
    p.loft(head, fur)
    nose, eye_y, eye_x, eye_z = {"stag":(1.40,1.52,1.04,.168),"boar":(1.18,.67,.72,.238),
                                 "hare":(.66,.53,.43,.144)}[name]
    for side in (-1,1):
        p.tube([(eye_x,eye_y,side*eye_z*.90),(eye_x,eye_y,side*eye_z*1.11)],
               [.043,.032],"eye",8)
        height = {"stag":.27,"boar":.19,"hare":.46}[name]
        root = (eye_x-.09,eye_y+.075,side*eye_z*.64)
        tip = (root[0]-.14,root[1]+height,root[2]+side*.11)
        p.tube([root,((root[0]+tip[0])/2,root[1]+height*.43,root[2]+side*.055),tip],
               [.055,.092,.009], [fur,"ear",fur],6)
        if name=="stag":
            antler = [(1,1.63,side*.12),(.86,1.90,side*.24),(.57,2.08,side*.32),(.38,2.30,side*.39)]
            p.tube(antler,[.051,.045,.032,.006],"linen")
            for i in (1,2):
                x,y,z = antler[i]
                p.tube([antler[i],(x+.095,y+.19,z+side*.045)],[.031,.004],"linen")
        if name=="boar":
            p.tube([(1.0,.43,side*.13),(1.11,.47,side*.20),(1.12,.58,side*.24)],
                   [.052,.033,.004],"linen")
    y = head[-1][1]
    p.loft([(nose-.075,y,.10,.068),(nose,y,.081,.056)],"hoof")
    x,y,rz,ry = body[0]
    p.tube([(x+.14,y+.09,0),(x-.14,y+(.17 if name=="hare" else -.08),0)],
           [.105,.055],"linen" if name!="boar" else fur)
    p.finish()
    for side in (-1,1):
        for front in (False,True):
            x,hip,knee,ankle,z = legs[int(front)]
            z *= side
            p = Part(name+("."+"front" if front else ".hind")+("L" if side<0 else "R"))
            p.tube([(x,hip,z),(x+knee,hip*.49,z),(x+ankle,.096,z),(x+ankle+.045,.045,z)],
                   [hip*.20,hip*.115,.044,.048],fur if name!="stag" else "hide")
            p.beam((x+ankle-.035,.052,z),(x+ankle+(.18 if name=="hare" else .102),.044,z),.094,.082,"hoof")
            p.finish()


def cargo():
    p = Part("case")
    for k in range(5):
        z = -.4+k*.20
        p.beam((-.57,0,z),(.57,0,z),.196,.79,"cedar" if k%2 else "endgrain")
    for x in (-.41,.41):
        p.beam((x,0,-.506),(x,0,.506),.092,.825,"iron")
        p.beam((x,.416,-.50),(x,.416,.50),.126,.032,"zinc")
    for z in (-.51,.51):
        p.beam((-.33,0,z),(.33,0,z),.022,.20,"linen")
        p.beam((-.20,0,z*1.02),(.20,0,z*1.02),.024,.047,"paint")
    p.finish()
    p = Part("buoy")
    n = 16
    levels = [(-.52,.025),(-.44,.29),(-.24,.47),(-.10,.51),(.10,.51),(.24,.47),(.44,.29),(.52,.025)]
    for i,(a,b) in enumerate(zip(levels,levels[1:])):
        p.rings([[(r*cos(2*pi*j/n),y,r*sin(2*pi*j/n)) for j in range(n)] for y,r in (a,b)],
                "linen" if i==3 else "paint")
    p.finish()


def caster():
    p = Part("caster")
    # A field instrument with a flared ceramic housing and paired copper coils.
    p.tube([(0,0,.27),(0,0,.16),(0,.015,-.05),(0,.025,-.39),(0,.02,-.48)],
           [.085,.135,.124,.095,.075], "zinc",8)
    for z in (-.08,-.14,-.20,-.26,-.32):
        p.tube([(0,.012,z),(0,.012,z-.022)],[.119,.116],"endgrain",10)
    p.tube([(0,.02,-.44),(0,.02,-.53)],[.10,.082],"iron",10)
    p.tube([(0,.02,-.532),(0,.02,-.543)],[.059,.053],"amber",10)
    p.beam((0,.08,.17),(0,.12,-.025),.13,.058,"linen")
    p.beam((0,-.065,.12),(0,-.235,.19),.102,.11,"shadow")
    p.beam((.095,.041,.122),(.095,.044,-.025),.022,.041,"amber")
    p.finish()


def ranger():
    p = Part("jacket")
    def band(y, width, depth):
        return [(x*width, y, z*depth) for x,z in
                [(-.78,-1),(.78,-1),(1,-.58),(1,.65),(.72,1),(-.72,1),(-1,.65),(-1,-.58)]]
    p.rings([band(-.26,.245,.16),band(-.19,.30,.19),band(.11,.345,.20),
             band(.23,.375,.16),band(.28,.19,.13)],"zinc")
    p.rings([band(-.18,.304,.195),band(-.13,.31,.198)],"shadow")
    p.beam((-.235,.235,-.137),(-.12,-.14,-.209),.057,.026,"timber")
    p.beam((.235,.235,-.137),(.12,-.14,-.209),.057,.026,"timber")
    p.beam((.11,.065,-.222),(.23,.065,-.204),.024,.083,"amber")
    p.beam((0,-.12,.22),(0,.16,.22),.30,.16,"cedar")
    p.tube([(-.18,.18,.24),(.18,.18,.24)],[.09,.09],"linen",9)
    p.finish()
    p=Part("helmet")
    p.rings([band(-.15,.175,.168),band(-.045,.205,.195),band(.125,.19,.18),
             band(.21,.11,.115)],"zinc")
    p.rings([band(-.035,.208,.201),band(.09,.208,.20)],"iron")
    p.beam((-.148,.035,-.202),(.148,.035,-.202),.021,.064,"amber")
    p.finish()
    p=Part("glove")
    p.tube([(.19,-.30,.38),(.115,-.19,.235),(.08,-.14,.143)],[.09,.077,.064],"zinc",8)
    p.tube([(.129,-.213,.253),(.11,-.185,.22)],[.083,.081],"linen",8)
    p.tube([(.08,-.16,.205),(.076,-.127,.132),(.05,-.092,.10)],[.065,.077,.059],"timber",8)
    for n in range(3):
        p.tube([(.072,-.13-n*.025,.137),(.025,-.12-n*.025,.088),(-.032,-.12-n*.025,.109)],
               [.025,.025,.019],"timber",6)
    p.finish()


def fern():
    p=Part("fern")
    for j in range(8):
        a=j*pi/4
        out=Vector((cos(a),0,sin(a)))
        side=Vector((-sin(a),0,cos(a)))
        tip=out*(.59+.10*sin(j*2.4))+Vector((0,.46+.07*cos(j),0))
        p.beam((0,0,0),tip,.018,.018,"tips")
        for k in range(1,6):
            t=k/7
            root=tip*t+Vector((0,.05*sin(pi*t),0))
            for sign in (-1,1):
                leaf=root+side*sign*(.12*(1-t)+.04)+out*.10
                p.solid([root,root+side*sign*.065+Vector((0,.024,0)),leaf,root+out*.082],
                        [(0,1,2),(0,2,3)],["needles","tips"])
    p.finish()


def export():
    # A deliberately small OBJ subset: triangulated positions, per-face materials, named moving parts.
    obj = ["# Field station kit. Y up, metres.", "mtllib field_station.mtl"]
    offset = 1
    for part in sorted(bpy.context.scene.objects, key=lambda o:o.name):
        mesh = part.data
        obj.append("o "+part.name)
        for v in mesh.vertices:
            x,y,z = v.co
            obj.append(f"v {x:.4f} {z:.4f} {-y:.4f}")
        mesh.calc_loop_triangles()
        previous = None
        for tri in mesh.loop_triangles:
            material = mesh.materials[tri.material_index].name
            if material != previous:
                obj.append("usemtl "+material)
                previous = material
            obj.append("f "+" ".join(str(i+offset) for i in tri.vertices))
        offset += len(mesh.vertices)
    (ROOT/"assets/field_station.obj").write_text("\n".join(obj)+"\n")
    mtl = []
    for name, mat in materials.items():
        mtl += ["newmtl "+name, "Kd "+" ".join(f"{v:.4f}" for v in mat.diffuse_color[:3])]
    (ROOT/"assets/field_station.mtl").write_text("\n".join(mtl)+"\n")


lodge()
tower()
vegetation()
wildlife("stag",[(-.85,.80,.10,.17),(-.63,.83,.29,.37),(-.27,.86,.31,.34),(.21,.89,.25,.29),(.52,.94,.29,.39),(.69,1,.16,.23)],
         [(.37,.99,.21,.23),(.65,1.18,.21,.31),(.91,1.39,.14,.18)],
         [(.81,1.45,.13,.16),(1.00,1.48,.185,.19),(1.19,1.42,.135,.13),(1.39,1.36,.091,.08)],
         [(-.57,.75,.15,-.07,.19),(.52,.79,.03,.035,.18)],"hide")
wildlife("boar",[(-.83,.53,.12,.16),(-.62,.57,.32,.34),(-.18,.62,.39,.43),(.28,.68,.37,.44),(.57,.66,.28,.32)],
         [(.33,.65,.29,.31),(.67,.60,.28,.24)],
         [(.48,.67,.25,.30),(.72,.62,.26,.23),(.97,.51,.17,.14),(1.16,.48,.14,.10)],
         [(-.55,.49,.08,-.02,.23),(.46,.51,-.03,.015,.22)],"boar")
wildlife("hare",[(-.51,.29,.12,.14),(-.34,.33,.24,.28),(-.11,.33,.22,.24),(.19,.29,.17,.19)],
         [(.09,.34,.15,.14),(.31,.43,.135,.15)],
         [(.25,.48,.118,.14),(.41,.49,.155,.15),(.55,.44,.11,.10),(.65,.43,.068,.064)],
         [(-.28,.33,.13,-.10,.14),(.25,.25,-.03,.065,.11)],"hare")
cargo()
caster()
ranger()
fern()
export()
