"""Refine the generated sheet scene. Safe to run once on the live MCP build."""
import bpy
import math
from mathutils import Vector

U = .55


def smoothstep(a, b, v):
    t = max(0, min(1, (v-a)/(b-a)))
    return t*t*(3-2*t)


def height(z):
    if z <= .25:
        return z
    if z <= .65:
        return .25 + (z-.25)*.62
    if z <= .85:
        return .498 + (z-.65)*.66
    return z-.22


def refine(scene):
    if scene.get("sheet_refined"):
        raise RuntimeError("This sheet scene has already been refined")
    asset = bpy.data.collections["Explorer | skinned asset"]
    rig = bpy.data.objects["Explorer | rig"]
    face = bpy.data.objects["Face | charcoal, no mouth"]
    # A flatter face extends under the hood and keeps the scarf below the face.
    for v in face.data.vertices:
        v.co.x *= .51/.49
        v.co.y *= .27/.375
        v.co.z *= .55/.505
    face.location.y = -.30*U
    face.location.z = 2.65*U

    eye = bpy.data.materials["07 | warm eyes"].node_tree.nodes.get("Principled BSDF")
    rgb = tuple(((int(h,16)/255+.055)/1.055)**2.4 for h in ("FF","CA","78"))
    eye.inputs["Base Color"].default_value = (*rgb,1)
    eye.inputs["Emission Color"].default_value = (*rgb,1)
    eye.inputs["Emission Strength"].default_value = 1.05

    # Pull the back of the hood into a soft, folded tip.
    hood_center = [(-.56,2.68),(-.52,2.69),(-.30,2.70),(-.02,2.70),
                   (.23,2.74),(.42,2.80),(.56,2.90),(.66,3.00),(.685,3.015)]

    def center_at(y):
        for (a,za),(b,zb) in zip(hood_center,hood_center[1:]):
            if a <= y <= b:
                return za+(zb-za)*(y-a)/(b-a)
        return hood_center[-1][1]

    for name in ("Hood | shaped shell", "Hood | crown seam"):
        obj = bpy.data.objects[name]
        for vert in obj.data.vertices:
            p = (obj.location + vert.co)/U
            if p.y <= .28:
                continue
            t = smoothstep(.28,.685,p.y)
            f = 1-.42*smoothstep(.35,.60,p.y)
            zc = center_at(p.y)
            p.x *= f
            p.z = zc+(p.z-zc)*f-.07*t*t*t
            p.y += .12*t
            vert.co = p*U-obj.location
        obj.data.update()

    # Replace the flat pack flap with a gently curved fabric-shaped leather panel.
    flap = bpy.data.objects["Pack | flap"]
    mesh = bpy.data.meshes.new("Pack flap | curved panel")
    verts, faces, uvs = [], [], []
    nx, nz = 16, 8

    def flap_point(u, v):
        width = .367*(.92+.08*math.sin(math.pi*v))
        return Vector((width*u, .759+.023*(1-u*u)*math.sin(math.pi*v),
                       (1.64+.060*abs(u)**3)*(1-v)+(2.00-.018*abs(u)**4)*v))*U

    for j in range(nz+1):
        for i in range(nx+1):
            verts.append(flap_point(2*i/nx-1,j/nz))
    for j in range(nz):
        for i in range(nx):
            a = j*(nx+1)+i
            faces.append((a,a+nx+1,a+nx+2,a+1))
            uvs.append(((i/nx,j/nz),(i/nx,(j+1)/nz),((i+1)/nx,(j+1)/nz),((i+1)/nx,j/nz)))
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv = mesh.uv_layers.new(name="UVMap")
    for poly, coords in zip(mesh.polygons,uvs):
        poly.use_smooth = True
        for index, co in zip(poly.loop_indices,coords):
            uv.data[index].uv = co
    mesh.materials.append(bpy.data.materials["09 | leather flap"])
    old_mesh = flap.data
    flap.data = mesh
    flap.location = (0,0,0)
    flap.vertex_groups.clear()
    group = flap.vertex_groups.new(name="Chest")
    group.add(list(range(len(mesh.vertices))),1,"REPLACE")
    for mod in list(flap.modifiers):
        if mod.type != "ARMATURE":
            flap.modifiers.remove(mod)
    solid = flap.modifiers.new("Leather thickness","SOLIDIFY")
    solid.thickness = .025*U
    bevel = flap.modifiers.new("Soft flap edges","BEVEL")
    bevel.width, bevel.segments = .008*U, 3
    if old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)

    # A subtle inset seam follows the curved lower edge and sides of the flap.
    path = [flap_point(-.88, .86-i*.76/12) for i in range(13)]
    path += [flap_point(-.88+1.76*i/24,.10) for i in range(1,25)]
    path += [flap_point(.88,.10+i*.76/12) for i in range(1,13)]
    verts, faces = [], []
    for i, p in enumerate(path):
        p = p+Vector((0,.003*U,0))
        tangent = (path[min(i+1,len(path)-1)]-path[max(i-1,0)]).normalized()
        a = tangent.cross(Vector((0,1,0))).normalized()
        b = tangent.cross(a).normalized()
        for k in range(8):
            t = math.tau*k/8
            verts.append(p+.0035*U*(a*math.cos(t)+b*math.sin(t)))
    for i in range(len(path)-1):
        for k in range(8):
            a, b = i*8+k, i*8+(k+1)%8
            faces.append((a,b,b+8,a+8))
    mesh = bpy.data.meshes.new("Pack flap seam")
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    for p in mesh.polygons: p.use_smooth = True
    mesh.materials.append(bpy.data.materials["10 | dark leather straps"])
    seam = bpy.data.objects.new("Pack | flap seam",mesh)
    asset.objects.link(seam)
    seam.parent = rig
    group = seam.vertex_groups.new(name="Chest")
    group.add(list(range(len(mesh.vertices))),1,"REPLACE")
    mod = seam.modifiers.new("Explorer deformation","ARMATURE")
    mod.object = rig

    # Shorten the lower legs while retaining the rounded boot toes.
    for obj in asset.objects:
        if obj.type != "MESH":
            continue
        origin = obj.location.z
        new_origin = height(origin/U)*U
        for v in obj.data.vertices:
            v.co.z = height((origin+v.co.z)/U)*U-new_origin
        obj.location.z = new_origin
        obj.data.update()
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    positions = [(b.name, b.head.copy(), b.tail.copy()) for b in rig.data.edit_bones]
    for name, head, tail in positions:
        b = rig.data.edit_bones[name]
        head.z, tail.z = height(head.z/U)*U, height(tail.z/U)*U
        b.head, b.tail = head, tail
    bpy.ops.object.mode_set(mode="OBJECT")
    scene["sheet_refined"] = True


def polish(scene):
    if scene.get("sheet_polished"):
        raise RuntimeError("This sheet scene has already been polished")
    # Lift a broad, tapered fold on the upper back of the hood.
    for name in ("Hood | shaped shell", "Hood | crown seam"):
        obj = bpy.data.objects[name]
        for vert in obj.data.vertices:
            p = (obj.location + vert.co)/U
            z = p.z+.22
            width = .055+.25*max(0,min(1,(z-2.78)/.40))
            fold = (smoothstep(.16,.43,p.y) * smoothstep(2.78,2.90,z)
                    * (1-smoothstep(3.08,3.29,z))
                    * math.exp(-(p.x/width)**4))
            p.y += .14*fold
            vert.co = p*U-obj.location
        obj.data.update()
    for name, color in (("01 | sage felt", "738C62"), ("06 | charcoal face", "191612")):
        mat = bpy.data.materials[name]
        rgb = tuple(((int(color[i:i+2],16)/255+.055)/1.055)**2.4 for i in (0,2,4))
        mat.diffuse_color = (*rgb,1)
        mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (*rgb,1)
    scene["sheet_polished"] = True


if __name__ == "__main__":
    if not globals().get("POLISH_ONLY"):
        refine(bpy.context.scene)
    polish(bpy.context.scene)
