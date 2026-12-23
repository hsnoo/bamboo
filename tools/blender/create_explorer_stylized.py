"""Build the Bamboo World explorer from the supplied turnaround sheets."""
import bpy
import math
from mathutils import Vector
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "characters"
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
for collection in list(bpy.data.collections):
    bpy.data.collections.remove(collection)
asset = bpy.data.collections.new("Explorer")
studio = bpy.data.collections.new("Studio")
bpy.context.scene.collection.children.link(asset)
bpy.context.scene.collection.children.link(studio)

def linear(v):
    return v / 12.92 if v < 0.04045 else ((v + 0.055) / 1.055) ** 2.4

def material(name, color, roughness=0.75, metallic=0.0, emission=0.0):
    rgb = tuple(linear(int(color[i:i+2], 16) / 255) for i in (0, 2, 4))
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Roughness"].default_value = roughness
    p.inputs["Metallic"].default_value = metallic
    if emission:
        p.inputs["Emission Color"].default_value = (*rgb, 1)
        p.inputs["Emission Strength"].default_value = emission
    return m

sage = material("Sage wool", "81996F", 0.87)
edge = material("Hood edge", "91A77F", 0.85)
lining = material("Hood lining", "53684B", 0.9)
cream = material("Oatmeal scarf and cuffs", "D2BD98", 0.85)
scarf_edge = material("Scarf fold", "C2AB86", 0.9)
face = material("Charcoal face", "29231E", 0.86)
eyes = material("Warm luminous eyes", "FFE0A0", 0.4, emission=1.7)
leather = material("Warm leather", "916544", 0.72)
leather_light = material("Leather flap", "A57853", 0.72)
strap = material("Leather straps", "785137", 0.78)
sole = material("Boot sole", "60422E", 0.85)
pants = material("Dark trousers", "4C3829", 0.9)
mitt = material("Mittens", "B1875F", 0.85)
metal = material("Brass hardware", "A88B58", 0.45, 0.55)

def move_to(obj, collection=asset):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    collection.objects.link(obj)
    return obj

def finish(obj, name, mat, collection=asset):
    obj.name = name
    move_to(obj, collection)
    obj.data.materials.append(mat)
    if obj.type == "MESH":
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj

def sphere(name, loc, scale, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, location=loc)
    obj = bpy.context.object
    obj.scale = scale
    return finish(obj, name, mat)

def box(name, loc, dims, bevel, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    finish(obj, name, mat)
    mod = obj.modifiers.new("Rounded edges", "BEVEL")
    mod.width = bevel
    mod.segments = 4
    obj.modifiers.new("Corner normals", "WEIGHTED_NORMAL")
    return obj

def tube(name, points, radius, mat, cyclic=False):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 12
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points)-1)
    for p, co in zip(spline.bezier_points, points):
        p.co = co
        p.handle_left_type = "AUTO"
        p.handle_right_type = "AUTO"
    spline.use_cyclic_u = cyclic
    obj = bpy.data.objects.new(name, curve)
    asset.objects.link(obj)
    obj.data.materials.append(mat)
    return obj

def mesh(name, verts, faces, mat, thickness=0, subdiv=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    asset.objects.link(obj)
    obj.data.materials.append(mat)
    for p in data.polygons:
        p.use_smooth = True
    if subdiv:
        sub = obj.modifiers.new("Smooth form", "SUBSURF")
        sub.levels = subdiv
    if thickness:
        solid = obj.modifiers.new("Fabric thickness", "SOLIDIFY")
        solid.thickness = thickness
        bevel = obj.modifiers.new("Soft edges", "BEVEL")
        bevel.width = 0.025
        bevel.segments = 3
    return obj

def limb(name, a, b, r1, r2, mat):
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=r1, radius2=r2,
                                    depth=(b-a).length, location=(a+b)/2)
    obj = bpy.context.object
    obj.rotation_euler = (b-a).to_track_quat("Z", "Y").to_euler()
    finish(obj, name, mat)
    bevel = obj.modifiers.new("Soft edges", "BEVEL")
    bevel.width = 0.045
    bevel.segments = 3
    return obj

# Hood shell, with a softly pointed rear and an open face.
N = 40
def hood_point(t, y, rx, rz, zc):
    # A gently pointed crown and a narrower opening at the neck.
    c, s = math.cos(t), math.sin(t)
    return (rx*c*(0.96 + .05*s), y,
            zc + rz*(s - .13*abs(c)*max(s, 0)))

hood_rings = [
    (-0.53, .55, .52, 2.69), (-.48, .59, .59, 2.67),
    (-.25, .65, .70, 2.68), (.04, .64, .69, 2.70),
    (.29, .54, .57, 2.73), (.48, .34, .37, 2.82),
    (.59, .14, .17, 2.93), (.62, .025, .035, 2.96),
]
verts, faces = [], []
for y, rx, rz, zc in hood_rings:
    for i in range(N):
        t = math.tau*i/N
        verts.append(hood_point(t, y, rx, rz, zc))
for j in range(len(hood_rings)-1):
    for i in range(N):
        a, b = j*N+i, j*N+(i+1)%N
        faces.append((a, a+N, b+N, b))
faces.append(tuple(range((len(hood_rings)-1)*N, len(hood_rings)*N)))
mesh("Hood | shell", verts, faces, sage, .055, 1)
rim = [hood_point(t, -.53, .55, .52, 2.69)
       for t in [math.tau*i/32 for i in range(32)]]
tube("Hood | rolled opening", rim, .022, edge, True)
sphere("Face | no mouth", (0,-.19,2.61), (.49,.39,.51), face)
for s in (-1, 1):
    eye = sphere("Eye L" if s < 0 else "Eye R", (s*.205,-.541,2.64), (.066,.025,.112), eyes)
    eye.rotation_euler[2] = s*.13

# Coat is a continuous flared shell with a small opening at the front.
coat_rings = [(.85,.69,.40,.13),(.89,.71,.41,.12),(1.12,.65,.38,.07),
              (1.48,.54,.32,.035),(1.82,.49,.30,.025),(2.02,.38,.26,.03)]
verts, faces = [], []
for z, rx, ry, gap in coat_rings:
    for i in range(N+1):
        t = gap + (math.tau-2*gap)*i/N
        verts.append((rx*math.sin(t), -ry*math.cos(t), z))
for j in range(len(coat_rings)-1):
    for i in range(N):
        a = j*(N+1)+i
        faces.append((a,a+1,a+N+2,a+N+1))
mesh("Coat | flared panels", verts, faces, sage, .045, 1)
sphere("Coat | inner body", (0,0,1.54), (.47,.28,.52), lining)
for s in (-1,1):
    tube("Coat | front hem seam", [(s*rx*math.sin(g),-ry*math.cos(g)+.009,z)
                                  for z,rx,ry,g in coat_rings[1:]], .005, edge)

# Scarf folds wrap around the neck.
for z, rx, ry, r, mat in [(2.00,.43,.32,.105,scarf_edge),
                           (2.09,.46,.35,.11,cream),
                           (2.17,.44,.34,.08,cream)]:
    pts = [(rx*math.cos(t), ry*math.sin(t), z+.025*math.sin(t+0.5))
           for t in [math.tau*i/24 for i in range(24)]]
    tube("Scarf | soft wrap", pts, r, mat, True)

for s in (-1,1):
    shoulder = (s*.42,0,1.91)
    wrist = (s*.76,-.035,1.40)
    limb("Sleeve", shoulder, wrist, .19, .155, sage)
    cuff_end = (s*.81,-.043,1.32)
    limb("Cuff", (s*.735,-.03,1.45), cuff_end, .18, .18, cream)
    sphere("Mitten", (s*.84,-.045,1.22), (.145,.15,.205), mitt)
    sphere("Mitten thumb", (s*.735,-.145,1.25), (.073,.078,.115), mitt)
    sphere("Trouser leg", (s*.255,.015,.79), (.205,.22,.31), pants)
    limb("Boot shaft", (s*.255,.015,.29), (s*.255,.015,.62), .18,.19,leather)
    limb("Boot cuff", (s*.255,.015,.55), (s*.255,.015,.65), .205,.205,leather_light)
    box("Boot sole", (s*.255,-.095,.095), (.39,.68,.15), .075, sole)
    box("Boot foot", (s*.255,-.10,.22), (.38,.65,.27), .12, leather)

# Backpack and the rolled blanket sit behind the coat.
box("Backpack | body", (0,.43,1.55), (.83,.43,.94), .15, leather)
box("Backpack | flap", (0,.665,1.82), (.78,.14,.40), .09, leather_light)
box("Backpack | pocket", (0,.69,1.37), (.60,.18,.36), .09, leather_light)
box("Backpack | buckle strap", (0,.757,1.66), (.115,.045,.22), .025, strap)
box("Backpack | buckle", (0,.788,1.61), (.13,.04,.09), .025, metal)
for s in (-1,1):
    box("Backpack | side pocket", (s*.43,.48,1.39), (.20,.30,.39), .075, leather_light)
    tube("Backpack | shoulder strap", [(s*.30,.43,1.92),(s*.37,.12,2.04),
         (s*.38,-.19,1.95),(s*.39,-.25,1.73),(s*.46,-.13,1.42),
         (s*.37,.38,1.24)], .046, strap)
limb("Bedroll", (-.52,.48,2.12), (.52,.48,2.12), .205,.205,cream)
for x in (-.31,.31):
    limb("Bedroll | binding", (x-.046,.48,2.12),(x+.046,.48,2.12),.214,.214,strap)
for s in (-1,1):
    pts = []
    for i in range(55):
        t = i/54*math.tau*2
        r = .16*(1-i/60)
        pts.append((s*.526,.48+r*math.cos(t),2.12+r*math.sin(t)))
    tube("Bedroll | spiral", pts, .009, scarf_edge)

# Convert curves to meshes for portable GLB export.
bpy.ops.object.select_all(action="DESELECT")
curves = [o for o in asset.objects if o.type == "CURVE"]
for o in curves:
    o.select_set(True)
if curves:
    bpy.context.view_layer.objects.active = curves[0]
    bpy.ops.object.convert(target="MESH")
bpy.ops.object.select_all(action="DESELECT")

floor_mat = material("Studio backdrop", "C4C2B7", .95)
bpy.ops.mesh.primitive_plane_add(size=200, location=(0,0,0))
floor = finish(bpy.context.object, "Studio floor", floor_mat, studio)
floor.hide_select = True
def aim(obj, target):
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat("-Z","Y").to_euler()
bpy.ops.object.camera_add(location=(5,-8,4.3))
cam = move_to(bpy.context.object, studio)
cam.name = "Studio camera"
aim(cam,(0,0,1.65))
cam.data.type = "ORTHO"
cam.data.ortho_scale = 4.55
scene = bpy.context.scene
scene.camera = cam
for name, loc, power, size, color in [
    ("Key",(-3,-4,7),850,5,(1,.89,.76)),
    ("Fill",(4,-2,4),450,4,(.78,.87,1)),
    ("Rim",(1,4,5),650,3,(1,.92,.79))]:
    bpy.ops.object.light_add(type="AREA",location=loc)
    light = move_to(bpy.context.object, studio)
    light.name = name
    light.data.energy = power
    light.data.shape = "DISK"
    light.data.size = size
    light.data.color = color
    aim(light,(0,0,1.6))
scene.world.use_nodes = True
background = scene.world.node_tree.nodes.get("Background")
background.inputs["Color"].default_value = (.72,.73,.68,1)
background.inputs["Strength"].default_value = .45
scene.render.engine = "CYCLES"
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1000
scene.render.resolution_y = 1000
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = str(OUT / "explorer-stylized-preview.png")
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
            area.spaces.active.region_3d.view_camera_zoom = 15
            area.spaces.active.shading.type = "MATERIAL"
            area.spaces.active.overlay.show_overlays = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "explorer-stylized.blend"))
bpy.ops.object.select_all(action="DESELECT")
for obj in asset.objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = next(o for o in asset.objects if o.name.startswith("Hood | shell"))
bpy.ops.export_scene.gltf(filepath=str(OUT / "explorer-stylized.glb"), export_format="GLB",
                          use_selection=True, export_apply=True, export_yup=True)
bpy.ops.render.render(write_still=True)
print("EXPLORER_COMPLETE", len(asset.objects))
