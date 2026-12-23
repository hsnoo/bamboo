"""Build the sheet-based Bamboo World explorer in a separate Blender scene.

Run through mcp_character.py --build. The original scene is left intact.
"""
import bpy
import math
from mathutils import Vector
from pathlib import Path
from array import array

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "characters"
OUT.mkdir(parents=True, exist_ok=True)
U = 0.55  # 3.4 design units become approximately 1.87 metres.
TAU = math.tau

if bpy.data.scenes.get("BAMBOO Explorer Sheet"):
    raise RuntimeError("A sheet scene already exists. Use a fresh Blender file to rebuild.")
reserved_objects = ("Hood | shaped shell", "Hood | crown seam", "Face | charcoal, no mouth",
                    "Pack | flap", "Explorer | rig")
reserved_materials = ("01 | sage felt", "06 | charcoal face", "07 | warm eyes",
                      "09 | leather flap", "10 | dark leather straps")
if any(bpy.data.objects.get(name) for name in reserved_objects) or any(
        bpy.data.materials.get(name) for name in reserved_materials):
    raise RuntimeError("Explorer names already exist. Use a fresh Blender file to rebuild.")
scene = bpy.data.scenes.new("BAMBOO Explorer Sheet")
bpy.context.window.scene = scene
asset = bpy.data.collections.new("Explorer | skinned asset")
studio = bpy.data.collections.new("Studio | preview only")
scene.collection.children.link(asset)
scene.collection.children.link(studio)
bindings = []


def srgb(v):
    return v / 12.92 if v < 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def material(name, hex_color, roughness, metallic=0, emission=0):
    rgb = tuple(srgb(int(hex_color[i:i + 2], 16) / 255) for i in (0, 2, 4))
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1)
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


sage = material("01 | sage felt", "7F986D", .84)
sage_edge = material("02 | folded sage edge", "89A277", .85)
lining = material("03 | shaded sage lining", "53694D", .9)
linen = material("04 | oatmeal scarf", "D3BE99", .87)
linen_low = material("05 | oatmeal fold", "C5AE89", .88)
face_mat = material("06 | charcoal face", "25211D", .88)
eye_mat = material("07 | warm eyes", "FFD995", .37, emission=1.45)
hide = material("08 | warm leather", "956440", .67)
flap = material("09 | leather flap", "A6744C", .68)
binding = material("10 | dark leather straps", "765038", .72)
sole_mat = material("11 | boot soles", "60432F", .8)
pants = material("12 | brown trousers", "4B392A", .91)
mitt = material("13 | mittens", "B3865B", .84)
brass = material("14 | muted brass", "A88A57", .43, .6)

# A restrained, tileable normal map gives fabric and leather a soft surface.
# It is packed into the blend and exported with the glTF materials.
size = 256
normal_image = bpy.data.images.new("Fine surface normal", width=size, height=size, alpha=False)
normal_image.colorspace_settings.name = "Non-Color"
pixels = array("f")
for y in range(size):
    v = TAU * y / size
    for x in range(size):
        u = TAU * x / size
        nx = .24 * math.sin(71*u + 3*math.sin(13*v)) + .13 * math.sin(43*u + 57*v)
        ny = .22 * math.sin(67*v + 3*math.sin(11*u)) + .12 * math.sin(51*v - 39*u)
        nz = math.sqrt(max(0, 1 - nx*nx - ny*ny))
        pixels.extend((.5 + nx*.5, .5 + ny*.5, .5 + nz*.5, 1))
normal_image.pixels.foreach_set(pixels)
normal_image.pack()
for mat, strength in ((sage,.14),(sage_edge,.14),(linen,.18),(linen_low,.18),
                      (hide,.09),(flap,.09),(binding,.09),(mitt,.12),(pants,.12)):
    nodes = mat.node_tree.nodes
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = normal_image
    tex.label = "Packed fine surface"
    tex.location = (-600, -100)
    normal = nodes.new("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = strength
    normal.location = (-300, -100)
    mat.node_tree.links.new(tex.outputs["Color"], normal.inputs["Color"])
    mat.node_tree.links.new(normal.outputs["Normal"], nodes.get("Principled BSDF").inputs["Normal"])


def catmull(points, steps=3):
    result = []
    for i in range(len(points)-1):
        p0, p1 = points[max(0,i-1)], points[i]
        p2, p3 = points[i+1], points[min(len(points)-1,i+2)]
        for j in range(steps):
            t = j / steps
            result.append(tuple(.5 * (2*b + (-a+c)*t + (2*a-5*b+4*c-d)*t*t
                                      + (-a+3*b-3*c+d)*t*t*t)
                                for a,b,c,d in zip(p0,p1,p2,p3)))
    result.append(tuple(points[-1]))
    return result


def register(obj, name, mat, bone=None):
    obj.name = name
    for collection in list(obj.users_collection):
        collection.objects.unlink(obj)
    asset.objects.link(obj)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    bindings.append((obj, bone))
    return obj


def ring_mesh(name, rings, mat, bone, closed=True, flip=False, caps=False, thickness=0):
    count, rows = len(rings[0]), len(rings)
    verts = [Vector(p) * U for ring in rings for p in ring]
    center = sum(verts, Vector()) / len(verts)
    faces, uv_faces = [], []
    segments = count if closed else count-1
    for j in range(rows-1):
        for i in range(segments):
            k = (i+1) % count
            face = (j*count+i, j*count+k, (j+1)*count+k, (j+1)*count+i)
            uv = ((i/segments,j/(rows-1)),((i+1)/segments,j/(rows-1)),
                  ((i+1)/segments,(j+1)/(rows-1)),(i/segments,(j+1)/(rows-1)))
            if flip:
                face, uv = tuple(reversed(face)), tuple(reversed(uv))
            faces.append(face)
            uv_faces.append(uv)
    if caps and closed:
        faces.extend((tuple(reversed(range(count))), tuple(range((rows-1)*count, rows*count))))
        uv_faces.extend(tuple((.5+.48*math.cos(TAU*i/count), .5+.48*math.sin(TAU*i/count))
                              for i in range(count)) for _ in range(2))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([v-center for v in verts], [], faces)
    mesh.update()
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for poly, uv in zip(mesh.polygons, uv_faces):
        poly.use_smooth = True
        for loop_index, coord in zip(poly.loop_indices, uv):
            uv_layer.data[loop_index].uv = coord
    obj = bpy.data.objects.new(name, mesh)
    asset.objects.link(obj)
    obj.location = center
    register(obj, name, mat, bone)
    if thickness:
        solid = obj.modifiers.new("Fabric thickness", "SOLIDIFY")
        solid.thickness = thickness * U
        solid.offset = -1
        bevel = obj.modifiers.new("Soft fabric edges", "BEVEL")
        bevel.width = .009 * U
        bevel.segments = 2
    return obj


def sphere(name, loc, scale, mat, bone):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, location=Vector(loc)*U)
    obj = bpy.context.object
    obj.scale = Vector(scale) * U
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for p in obj.data.polygons:
        p.use_smooth = True
    return register(obj, name, mat, bone)


def box(name, loc, dims, radius, mat, bone):
    bpy.ops.mesh.primitive_cube_add(size=1, location=Vector(loc)*U)
    obj = bpy.context.object
    obj.dimensions = Vector(dims)*U
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = obj.modifiers.new("Rounded leather edges", "BEVEL")
    bevel.width = radius*U
    bevel.segments = 5
    bevel.harden_normals = True
    normals = obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    normals.keep_sharp = True
    return register(obj, name, mat, bone)


def sweep(name, controls, mat, bone, sides=16, steps=3):
    # Controls contain x, y, z and two radii. A stable frame follows the path.
    samples = catmull(controls, steps)
    centers = [Vector(p[:3]) for p in samples]
    rings = []
    for i, p in enumerate(samples):
        tangent = centers[min(i+1,len(centers)-1)] - centers[max(0,i-1)]
        tangent.normalize()
        u = Vector((0,1,0)).cross(tangent)
        if u.length < .05:
            u = Vector((1,0,0)).cross(tangent)
        u.normalize()
        v = tangent.cross(u).normalized()
        rings.append([centers[i] + u*max(.001,p[3])*math.cos(TAU*k/sides)
                      + v*max(.001,p[4])*math.sin(TAU*k/sides) for k in range(sides)])
    return ring_mesh(name, rings, mat, bone, caps=True)


def line(name, points, radius, mat, bone, cyclic=False):
    # Bevelled curves are converted to portable mesh tubes before export.
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 8
    curve.bevel_depth = radius*U
    curve.bevel_resolution = 2
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points)-1)
    for p, co in zip(spline.bezier_points, points):
        p.co = Vector(co)*U
        p.handle_left_type = "AUTO"
        p.handle_right_type = "AUTO"
    spline.use_cyclic_u = cyclic
    obj = bpy.data.objects.new(name, curve)
    asset.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.object
    for p in obj.data.polygons:
        p.use_smooth = True
    return register(obj, name, mat, bone)


# Hood: a swept open shell with a soft pointed crown and a tucked rear tip.
hood_profile = catmull([
    (-.56,.535,.53,2.68),(-.52,.57,.59,2.69),(-.30,.635,.675,2.70),
    (-.02,.65,.70,2.70),(.23,.56,.60,2.74),(.42,.36,.40,2.80),
    (.56,.19,.21,2.90),(.66,.065,.075,3.00),(.685,.008,.012,3.015)
], 3)


def hood_point(t, p):
    y, rx, rz, zc = p
    c, s = math.cos(t), math.sin(t)
    return (max(.002,rx)*c*(.96+.045*s), y,
            zc+max(.002,rz)*(s-.14*abs(c)*max(0,s)))


hood_rings = [[hood_point(TAU*i/48, p) for i in range(48)] for p in hood_profile]
ring_mesh("Hood | shaped shell", hood_rings, sage, "Head", flip=True, thickness=.045)
line("Hood | bound opening", hood_rings[0], .013, sage_edge, "Head", True)
line("Hood | crown seam", [hood_point(math.pi/2, p) for p in hood_profile[::2]],
     .0045, sage_edge, "Head")
sphere("Face | charcoal, no mouth", (0,-.205,2.64), (.49,.375,.505), face_mat, "Head")
for sign in (-1,1):
    eye = sphere("Eye " + ("L" if sign > 0 else "R"), (sign*.195,-.559,2.65),
                 (.064,.028,.108), eye_mat, "Head")
    eye.rotation_euler[2] = sign*.13

# The coat has a continuous back and a small split at the front hem.
coat_profile = catmull([
    (.85,.69,.405,.115),(.89,.70,.412,.105),(1.10,.65,.385,.075),
    (1.42,.56,.345,.036),(1.72,.50,.31,.015),(1.92,.43,.285,.012),
    (2.035,.35,.255,.012)
], 3)
coat_rings = []
for z, rx, ry, gap in coat_profile:
    ring = []
    for i in range(49):
        t = gap + (TAU-2*gap)*i/48
        ripple = 1 + .009*math.cos(6*t+.4)*max(0,(2.035-z)/1.185)
        ring.append((rx*math.sin(t)*ripple, -ry*math.cos(t)*ripple,
                     z+.006*math.cos(2*t)*max(0,(2.035-z)/1.185)))
    coat_rings.append(ring)
ring_mesh("Coat | flared open front", coat_rings, sage, "Coat", closed=False, thickness=.045)
sphere("Coat | inner layer", (0,0,1.50), (.46,.285,.53), lining, "Chest")
for side in (0,-1):
    line("Coat | front edge", [r[side] for r in coat_rings[::2]], .005, sage_edge, "Coat")
line("Coat | hem seam", coat_rings[1], .004, sage_edge, "Coat")


def scarf_wrap(name, z0, rx, ry, radial, vertical, phase, mat):
    verts, faces, uvs = [], [], []
    n, m = 48, 12
    for i in range(n):
        t = TAU*i/n
        for j in range(m):
            p = TAU*j/m
            verts.append(((rx+radial*math.cos(p))*math.sin(t),
                          -(ry+radial*math.cos(p))*math.cos(t),
                          z0+vertical*math.sin(p)-.035*max(0,math.cos(t))+.025*math.sin(t+phase)))
    for i in range(n):
        for j in range(m):
            faces.append((i*m+j, ((i+1)%n)*m+j, ((i+1)%n)*m+(j+1)%m, i*m+(j+1)%m))
            uvs.append(((i/n,j/m),((i+1)/n,j/m),((i+1)/n,(j+1)/m),(i/n,(j+1)/m)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([Vector(v)*U for v in verts], [], faces)
    mesh.update()
    uv = mesh.uv_layers.new(name="UVMap")
    for poly, coords in zip(mesh.polygons, uvs):
        poly.use_smooth = True
        for index, coord in zip(poly.loop_indices, coords):
            uv.data[index].uv = coord
    obj = bpy.data.objects.new(name, mesh)
    asset.objects.link(obj)
    return register(obj, name, mat, "Neck")


scarf_wrap("Scarf | lower wrap", 2.025,.405,.31,.105,.10,.4,linen_low)
scarf_wrap("Scarf | upper wrap", 2.135,.43,.325,.105,.105,2.4,linen)

# Sleeves, mittens, trousers and boots.
def boot_rings(x, profile):
    result = []
    for z, rx, ry, cy in catmull(profile, 2):
        ring = []
        for i in range(32):
            t = TAU*i/32
            s, c = math.sin(t), math.cos(t)
            px = math.copysign(abs(s)**.75, s)*rx*(1+.09*c)
            py = -math.copysign(abs(c)**.78, c)*ry
            ring.append((x+px,cy+py,z))
        result.append(ring)
    return result


for sign, suffix in ((-1,".R"),(1,".L")):
    x = sign*.255
    sleeve = [(sign*.37,.00,1.91,.12,.16),(sign*.45,.00,1.88,.19,.19),
              (sign*.57,-.015,1.73,.18,.18),(sign*.69,-.025,1.54,.155,.16),
              (sign*.77,-.04,1.40,.15,.15)]
    sweep("Sleeve"+suffix, sleeve, sage, "Sleeve"+suffix, 20)
    cuff = [(sign*.738,-.035,1.46,.165,.17),(sign*.75,-.04,1.44,.18,.18),
            (sign*.805,-.045,1.34,.18,.18),(sign*.815,-.045,1.32,.16,.16)]
    sweep("Cuff"+suffix, cuff, linen, "Forearm"+suffix, 20, 2)
    sphere("Mitten"+suffix, (sign*.846,-.045,1.205), (.142,.15,.195), mitt, "Hand"+suffix)
    sphere("Mitten thumb"+suffix, (sign*.737,-.145,1.235), (.072,.081,.11), mitt, "Hand"+suffix)
    sphere("Trouser leg"+suffix, (x,.01,.79), (.205,.215,.31), pants, "Thigh"+suffix)
    shaft = [(x,.015,.22,.15,.16),(x,.015,.30,.17,.18),
             (x,.015,.50,.175,.18),(x,.015,.58,.19,.19)]
    sweep("Boot shaft"+suffix, shaft, hide, "Shin"+suffix, 24)
    cuff = [(x,.015,.545,.188,.19),(x,.015,.56,.205,.205),
            (x,.015,.635,.205,.205),(x,.015,.65,.19,.19)]
    sweep("Boot cuff"+suffix, cuff, flap, "Shin"+suffix, 24, 2)
    sole = boot_rings(x, [(.015,.17,.295,-.115),(.03,.19,.33,-.115),
                          (.075,.19,.33,-.115),(.095,.18,.31,-.115)])
    ring_mesh("Boot sole"+suffix, sole, sole_mat, "Foot"+suffix, caps=True)
    foot = boot_rings(x, [(.085,.176,.308,-.115),(.12,.185,.315,-.115),
                         (.19,.177,.30,-.11),(.25,.157,.24,-.065),(.30,.145,.16,.005)])
    ring_mesh("Boot upper"+suffix, foot, hide, "Foot"+suffix, caps=True)
    line("Boot welt"+suffix, sole[-1], .006, flap, "Foot"+suffix, True)

# Backpack, flap, small pockets and rolled blanket.
box("Pack | rounded body", (0,.465,1.56), (.82,.43,.91), .14, hide, "Chest")
box("Pack | flap", (0,.681,1.81), (.76,.14,.40), .095, flap, "Chest")
box("Pack | front pocket", (0,.694,1.37), (.59,.16,.32), .08, flap, "Chest")
box("Pack | clasp strap", (0,.77,1.65), (.105,.045,.19), .022, binding, "Chest")
box("Pack | clasp", (0,.796,1.61), (.12,.032,.082), .023, brass, "Chest")
for sign, suffix in ((-1,".R"),(1,".L")):
    box("Pack | side pocket"+suffix, (sign*.414,.48,1.40), (.19,.29,.36), .07, flap, "Chest")
    # Broad leather shoulder straps lie against the coat.
    path = catmull([(sign*.29,.45,1.91),(sign*.36,.15,2.02),
                    (sign*.38,-.12,1.99),(sign*.39,-.245,1.83),
                    (sign*.42,-.245,1.60),(sign*.47,-.10,1.40),
                    (sign*.36,.40,1.24)], 4)
    rings = [[(p[0]-.047,p[1],p[2]),(p[0]+.047,p[1],p[2])] for p in path]
    ring_mesh("Pack | shoulder strap"+suffix, rings, binding, "Chest", closed=False, thickness=.027)

# Bedroll axis runs left to right across the top of the pack.
roll = []
for x, radius in catmull([(-.53,.17),(-.515,.20),(-.47,.207),
                          (-.25,.196),(0,.20),(.25,.196),(.47,.207),(.515,.20),(.53,.17)], 2):
    roll.append([(x,.49+radius*math.cos(TAU*i/32),2.11+radius*math.sin(TAU*i/32)) for i in range(32)])
ring_mesh("Bedroll | fabric", roll, linen, "Chest", caps=True)
for x in (-.30,.30):
    band = [[(xx,.49+.207*math.cos(TAU*i/32),2.11+.207*math.sin(TAU*i/32))
             for i in range(32)] for xx in (x-.045,x+.045)]
    ring_mesh("Bedroll | leather binding", band, binding, "Chest", thickness=.009)
for sign in (-1,1):
    spiral = []
    for i in range(64):
        t = TAU*2.05*i/63
        r = .158*(1-i/70)
        spiral.append((sign*.534,.49+r*math.cos(t),2.11+r*math.sin(t)))
    line("Bedroll | rolled edge", spiral, .006, linen_low, "Chest")

# A simple deform rig. Clothes remain separate and use smooth weights where needed.
rig_data = bpy.data.armatures.new("Explorer skeleton")
rig = bpy.data.objects.new("Explorer | rig", rig_data)
asset.objects.link(rig)
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")


def bone(name, head, tail, parent=None, deform=True, connected=False):
    b = rig_data.edit_bones.new(name)
    b.head, b.tail = Vector(head)*U, Vector(tail)*U
    b.use_deform = deform
    if parent:
        b.parent = rig_data.edit_bones[parent]
        b.use_connect = connected


bone("Root", (0,0,0), (0,0,.18), deform=False)
bone("Pelvis", (0,0,.91), (0,0,1.23), "Root")
bone("Spine", (0,0,1.23), (0,0,1.60), "Pelvis", connected=True)
bone("Chest", (0,0,1.60), (0,0,1.97), "Spine", connected=True)
bone("Neck", (0,0,1.97), (0,0,2.23), "Chest", connected=True)
bone("Head", (0,0,2.23), (0,0,3.34), "Neck", connected=True)
for sign, suffix in ((-1,".R"),(1,".L")):
    bone("UpperArm"+suffix, (sign*.39,0,1.90), (sign*.64,-.02,1.64), "Chest")
    bone("Forearm"+suffix, (sign*.64,-.02,1.64), (sign*.81,-.045,1.34),
         "UpperArm"+suffix, connected=True)
    bone("Hand"+suffix, (sign*.81,-.045,1.34), (sign*.86,-.045,1.07),
         "Forearm"+suffix, connected=True)
    bone("Thigh"+suffix, (sign*.255,.01,.99), (sign*.255,.01,.62), "Pelvis")
    bone("Shin"+suffix, (sign*.255,.01,.62), (sign*.255,.01,.25), "Thigh"+suffix, connected=True)
    bone("Foot"+suffix, (sign*.255,.01,.25), (sign*.255,-.36,.10), "Shin"+suffix, connected=True)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()


def smoothstep(a, b, value):
    t = max(0,min(1,(value-a)/(b-a)))
    return t*t*(3-2*t)


for obj, binding_name in bindings:
    if not binding_name:
        continue
    groups = {}
    for vertex in obj.data.vertices:
        pos = (obj.matrix_world @ vertex.co) / U
        if binding_name == "Coat":
            spine = smoothstep(1.15,1.46,pos.z)
            chest = smoothstep(1.48,1.79,pos.z)
            weights = {"Pelvis": 1-spine, "Spine": spine*(1-chest), "Chest": chest}
        elif binding_name.startswith("Sleeve"):
            suffix = binding_name[-2:]
            fore = 1-smoothstep(1.53,1.75,pos.z)
            weights = {"UpperArm"+suffix: 1-fore, "Forearm"+suffix: fore}
        else:
            weights = {binding_name: 1}
        for name, weight in weights.items():
            if weight > .0001:
                if name not in groups:
                    groups[name] = obj.vertex_groups.new(name=name)
                groups[name].add([vertex.index], weight, "REPLACE")
    obj.parent = rig
    modifier = obj.modifiers.new("Explorer deformation", "ARMATURE")
    modifier.object = rig
    # Deformation must precede thickness and corner modifiers.
    obj.modifiers.move(len(obj.modifiers)-1, 0)

# Keep the same finishing pass available for the live MCP scene.
refine_path = Path(__file__).with_name("refine_explorer_sheet.py")
exec(compile(refine_path.read_text(encoding="utf-8"), str(refine_path), "exec"),
     {"__name__": "__main__", "__file__": str(refine_path)})

# Studio objects are kept outside the exported asset collection.
floor_mat = material("Studio | warm neutral", "C9C5B9", .93)
bpy.ops.mesh.primitive_plane_add(size=100*U, location=(0,0,0))
floor = bpy.context.object
for c in list(floor.users_collection): c.objects.unlink(floor)
studio.objects.link(floor)
floor.name = "Studio floor"
floor.data.materials.append(floor_mat)
floor.hide_select = True


def studio_move(obj, name):
    for c in list(obj.users_collection): c.objects.unlink(obj)
    studio.objects.link(obj)
    obj.name = name
    return obj


def aim(obj, point):
    obj.rotation_euler = (Vector(point)*U-obj.location).to_track_quat("-Z","Y").to_euler()


bpy.ops.object.camera_add(location=Vector((4.0,-7.5,3.65))*U)
camera = studio_move(bpy.context.object, "Studio camera")
aim(camera, (0,0,1.70))
camera.data.type = "ORTHO"
camera.data.ortho_scale = 4.35*U
scene.camera = camera
for name, loc, power, size, color in [
    ("Key",(-3,-4,7),850,5,(1,.90,.78)),
    ("Fill",(4,-3,4),480,4,(.80,.88,1)),
    ("Rim",(1,4,5),720,3,(1,.92,.81))]:
    bpy.ops.object.light_add(type="AREA", location=Vector(loc)*U)
    light = studio_move(bpy.context.object, name)
    light.data.energy = power*U*U
    light.data.shape = "DISK"
    light.data.size = size*U
    light.data.color = color
    aim(light, (0,0,1.6))
world = bpy.data.worlds.new("Explorer studio world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (.75,.75,.71,1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = .45
scene.world = world
scene.render.engine = "CYCLES"
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 900
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = str(OUT / "explorer-sheet-preview.png")

for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
            area.spaces.active.region_3d.view_camera_zoom = 12
            area.spaces.active.shading.type = "MATERIAL"
            area.spaces.active.overlay.show_overlays = False

bpy.ops.object.select_all(action="DESELECT")
for obj in asset.objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=str(OUT / "explorer-sheet.glb"), export_format="GLB",
                          use_selection=True, export_apply=True, export_skins=True,
                          export_animations=False, export_yup=True)
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "explorer-sheet.blend"), copy=True)
print("EXPLORER_SHEET_COMPLETE", len(bindings), "meshes;", len(rig_data.bones), "bones")
