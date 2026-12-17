"""Create a textured, studio-ready bamboo design sheet and GLB asset."""
import bpy
import math
import os
from array import array
from mathutils import Vector


PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUTPUT_DIR = os.path.join(PROJECT_DIR, 'public', 'models', 'environment')
TEXTURE_DIR = os.path.join(PROJECT_DIR, 'public', 'textures', 'bamboo')


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.collections,):
        for block in list(datablocks):
            if block.name != 'Collection':
                datablocks.remove(block)
    root = bpy.context.scene.collection
    old = bpy.data.collections.get('Collection')
    if old:
        bpy.data.collections.remove(old)
    asset = bpy.data.collections.new('Bamboo Specimens')
    stage = bpy.data.collections.new('Studio Presentation')
    root.children.link(asset)
    root.children.link(stage)
    return asset, stage


def generated_image(name, width, height, color_fn, output_path):
    values = array('f')
    for y in range(height):
        v = y / (height - 1)
        for x in range(width):
            u = x / (width - 1)
            color = color_fn(u, v, x, y, width, height)
            values.extend((color[0], color[1], color[2], 1.0))
    image = bpy.data.images.new(name, width=width, height=height, alpha=False, float_buffer=False)
    image.pixels.foreach_set(values)
    image.filepath_raw = output_path
    image.file_format = 'PNG'
    image.save()
    image.pack()
    return image


def fiber_value(u, v):
    fine = math.sin(u * math.tau * 83 + math.sin(v * 40) * 0.18) * 0.022
    medium = math.sin(u * math.tau * 29 + math.sin(v * 19) * 0.28) * 0.026
    broad = math.sin(u * math.tau * 7 + math.sin(v * 11) * 0.38) * 0.025
    fleck = math.sin((u * 331 + v * 173) * math.tau) * math.sin((u * 97 - v * 229) * math.tau) * 0.009
    return fine + medium + broad + fleck


def make_textures():
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    os.makedirs(TEXTURE_DIR, exist_ok=True)
    stem_path = os.path.join(TEXTURE_DIR, 'bamboo-stem-albedo.png')
    rough_path = os.path.join(TEXTURE_DIR, 'bamboo-stem-roughness.png')
    normal_path = os.path.join(TEXTURE_DIR, 'bamboo-stem-normal.png')
    leaf_path = os.path.join(TEXTURE_DIR, 'bamboo-leaf-albedo.png')
    size = 512

    def stem_color(u, v, x, y, width, height):
        f = fiber_value(u, v)
        top_light = 0.025 * v
        return (max(0.0, 0.19 + f + top_light), max(0.0, 0.37 + f * 1.15 + top_light), max(0.0, 0.105 + f * 0.68 + top_light * 0.6))

    def roughness_color(u, v, x, y, width, height):
        value = 0.68 + fiber_value(u, v) * 1.8 + 0.025 * math.sin(v * 68 + u * 12)
        return (value, value, value)

    stem_image = generated_image('Bamboo | longitudinal fiber albedo', size, size * 2, stem_color, stem_path)
    rough_image = generated_image('Bamboo | satin roughness', size, size * 2, roughness_color, rough_path)

    # A tangent-space normal texture from the same fine vertical relief pattern.
    normal_values = array('f')
    width, height = size, size * 2
    for y in range(height):
        v = y / (height - 1)
        for x in range(width):
            u = x / (width - 1)
            dx = (fiber_value((x + 1) / (width - 1), v) - fiber_value((x - 1) / (width - 1), v)) * 3.4
            dy = (fiber_value(u, min(1.0, v + 1 / height)) - fiber_value(u, max(0.0, v - 1 / height))) * 2.2
            normal = Vector((-dx, -dy, 1.0)).normalized()
            normal_values.extend(((normal.x + 1) * 0.5, (normal.y + 1) * 0.5, (normal.z + 1) * 0.5, 1.0))
    normal_image = bpy.data.images.new('Bamboo | subtle fiber normal', width=width, height=height, alpha=False, float_buffer=False)
    normal_image.pixels.foreach_set(normal_values)
    normal_image.filepath_raw = normal_path
    normal_image.file_format = 'PNG'
    normal_image.save()
    normal_image.pack()

    def leaf_color(u, v, x, y, width, height):
        # Narrow pale midrib plus fine oblique veins, with softly shaded edges.
        center_distance = abs(u - 0.5)
        midrib = math.exp(-center_distance * 250) * 0.13
        phase = ((u - 0.5) - (v - 0.5) * 0.28) * 37
        side_vein = max(0.0, math.cos(phase * math.tau)) ** 28
        edge = max(0.72, 1.0 - center_distance * 0.55)
        grain = math.sin(u * 613 + v * 109) * 0.009 + math.sin(u * 197 - v * 317) * 0.006
        g = (0.31 + midrib + side_vein * 0.036 + grain) * edge
        return (max(0.0, 0.13 + midrib * 0.3 + grain) * edge, max(0.0, g), max(0.0, 0.07 + midrib * 0.1 + grain * 0.45) * edge)

    leaf_image = generated_image('Bamboo | leaf veins albedo', size, size, leaf_color, leaf_path)
    return stem_image, rough_image, normal_image, leaf_image


def image_material(name, color_image, roughness=0.7, roughness_image=None, normal_image=None, tint=(1, 1, 1, 1)):
    material = bpy.data.materials.new(name)
    material.diffuse_color = tint
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    principled = nodes.get('Principled BSDF')
    principled.inputs['Roughness'].default_value = roughness
    uv = nodes.new('ShaderNodeTexCoord')
    color = nodes.new('ShaderNodeTexImage')
    color.image = color_image
    color.interpolation = 'Linear'
    links.new(uv.outputs['UV'], color.inputs['Vector'])
    links.new(color.outputs['Color'], principled.inputs['Base Color'])
    if roughness_image:
        rough = nodes.new('ShaderNodeTexImage')
        rough.image = roughness_image
        rough.image.colorspace_settings.name = 'Non-Color'
        links.new(uv.outputs['UV'], rough.inputs['Vector'])
        links.new(rough.outputs['Color'], principled.inputs['Roughness'])
    if normal_image:
        normal_tex = nodes.new('ShaderNodeTexImage')
        normal_tex.image = normal_image
        normal_tex.image.colorspace_settings.name = 'Non-Color'
        links.new(uv.outputs['UV'], normal_tex.inputs['Vector'])
        normal = nodes.new('ShaderNodeNormalMap')
        normal.inputs['Strength'].default_value = 0.24
        links.new(normal_tex.outputs['Color'], normal.inputs['Color'])
        links.new(normal.outputs['Normal'], principled.inputs['Normal'])
    return material


def make_stem(name, x, y, height, base_radius, lean, material, node_material, leaf_material, collection, seed):
    rng = seed
    def random():
        nonlocal rng
        rng = (rng * 48271) % 2147483647
        return (rng - 1) / 2147483646

    segment_count = 8
    segment_lengths = [height * (0.112 + 0.006 * math.sin(i * 1.4 + seed)) for i in range(segment_count)]
    total = sum(segment_lengths)
    segment_lengths = [v * height / total for v in segment_lengths]
    node_heights = []
    running = 0.0
    for segment_length in segment_lengths[:-1]:
        running += segment_length
        node_heights.append(running)

    radial = 32
    profile = [(0.0, 1.04)]
    for node_index, node_z in enumerate(node_heights):
        start = 0.0 if node_index == 0 else node_heights[node_index - 1]
        end = node_z
        length = end - start
        for t in (0.08, 0.20, 0.43, 0.68, 0.87, 0.96):
            profile.append((start + length * t, 1.0 - 0.026 * math.sin(t * math.pi) + 0.012 * math.sin(t * math.tau)))
        profile.extend(((node_z - 0.033, 1.022), (node_z - 0.017, 1.070), (node_z, 1.105), (node_z + 0.018, 1.075), (node_z + 0.042, 1.018)))
    start = node_heights[-1]
    length = height - start
    for t in (0.12, 0.3, 0.52, 0.72, 0.88, 0.97, 1.0):
        profile.append((start + length * t, 1.0 - 0.026 * math.sin(t * math.pi) + 0.012 * math.sin(t * math.tau)))
    profile.sort(key=lambda p: p[0])

    vertices, faces, uv_by_vertex = [], [], []
    for z, bulge in profile:
        t = z / height
        center_x = x + lean[0] * t * t
        center_y = y + lean[1] * t * t
        radius = base_radius * (1.0 - 0.34 * t) * bulge
        for side in range(radial + 1):
            angle = math.tau * side / radial
            wobble = 1.0 + 0.003 * math.sin(angle * 5 + z * 2.3) + 0.002 * math.sin(angle * 11 - z * 1.7)
            vertices.append((center_x + math.cos(angle) * radius * wobble, center_y + math.sin(angle) * radius * wobble, z))
            section = min(int(t * segment_count), segment_count - 1)
            section_start = sum(segment_lengths[:section])
            v = max(0.0, min(1.0, (z - section_start) / segment_lengths[section]))
            uv_by_vertex.append((side / radial, v))
    ring_count = len(profile)
    for ring in range(ring_count - 1):
        for side in range(radial):
            a = ring * (radial + 1) + side
            b = a + 1
            c = a + radial + 1
            d = c + 1
            faces.append((a, b, d, c))
    faces.extend((tuple(reversed(range(radial + 1))), tuple((ring_count - 1) * (radial + 1) + side for side in range(radial + 1))))
    mesh = bpy.data.meshes.new(name + ' internodes and fiber surface')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    uv_layer = mesh.uv_layers.new(name='Internode UV')
    for polygon in mesh.polygons:
        polygon.use_smooth = True
        for loop_index in polygon.loop_indices:
            vi = mesh.loops[loop_index].vertex_index
            uv_layer.data[loop_index].uv = uv_by_vertex[vi]
    obj = bpy.data.objects.new(name + ' | segmented culm', mesh)
    mesh.name = obj.name
    collection.objects.link(obj)
    obj.data.materials.append(material)
    obj['internode_count'] = segment_count
    obj['design_notes'] = 'Tapered green bamboo with raised node collars, slight natural curvature, and longitudinal fiber PBR texture.'

    for index, node_z in enumerate(node_heights):
        t = node_z / height
        radius = base_radius * (1.0 - 0.34 * t)
        bpy.ops.mesh.primitive_torus_add(major_radius=radius * 1.04, minor_radius=max(0.009, radius * 0.12), major_segments=32, minor_segments=8,
                                         location=(x + lean[0] * t * t, y + lean[1] * t * t, node_z))
        collar = bpy.context.object
        collar.name = name + ' | raised node collar %02d' % (index + 1)
        collar.data.name = collar.name
        for old_collection in list(collar.users_collection):
            old_collection.objects.unlink(collar)
        collection.objects.link(collar)
        collar.data.materials.append(node_material)
        for polygon in collar.data.polygons:
            polygon.use_smooth = True
        collar['detail'] = 'Subtle pale olive node ring'

    # Branches and leaf fans begin on the upper internodes, like a real bamboo crown.
    branch_vertices, branch_faces = [], []
    leaf_vertices, leaf_faces, leaf_uvs = [], [], []
    leaf_colors = []

    def add_twig(start_point, end_point, radius_start, radius_end):
        a = Vector(start_point)
        b = Vector(end_point)
        direction = (b - a).normalized()
        side = direction.cross(Vector((0, 0, 1)))
        if side.length < 1e-5:
            side = direction.cross(Vector((0, 1, 0)))
        side.normalize()
        other = direction.cross(side).normalized()
        offset = len(branch_vertices)
        sides = 7
        for point, radius_value in ((a, radius_start), (b, radius_end)):
            for i in range(sides):
                angle = math.tau * i / sides
                v = point + (side * math.cos(angle) + other * math.sin(angle)) * radius_value
                branch_vertices.append(tuple(v))
        for i in range(sides):
            branch_faces.append((offset + i, offset + (i + 1) % sides, offset + sides + (i + 1) % sides, offset + sides + i))

    def add_leaf(base_point, direction, leaf_length, leaf_width, roll):
        direction = Vector(direction).normalized()
        side = direction.cross(Vector((0, 0, 1)))
        if side.length < 1e-4:
            side = direction.cross(Vector((0, 1, 0)))
        side.normalize()
        side.rotate(__import__('mathutils').Quaternion(direction, roll))
        normal = side.cross(direction).normalized()
        offset = len(leaf_vertices)
        rows = 9
        for row in range(rows + 1):
            t = row / rows
            width = leaf_width * (math.sin(math.pi * t) ** 0.82) * (0.88 + 0.12 * math.sin(t * math.pi * 2))
            center = Vector(base_point) + direction * (leaf_length * t) + normal * (0.065 * math.sin(math.pi * t))
            for u in (0.0, 0.5, 1.0):
                lateral = (u - 0.5) * width
                ridge = 0.024 * math.sin(math.pi * t) if u == 0.5 else 0.0
                point = center + side * lateral + normal * ridge
                leaf_vertices.append(tuple(point))
                leaf_uvs.append((u, t))
                leaf_colors.append((0.88 + 0.12 * math.sin(t * math.pi), 0.96 + 0.04 * math.sin(t * math.pi), 0.9 + 0.1 * math.sin(t * math.pi), 1.0))
        for row in range(rows):
            a = offset + row * 3
            # Reverse the face winding so the leaf's lit face points toward its crown.
            leaf_faces.extend(((a, a + 4, a + 3, a + 1), (a + 1, a + 5, a + 4, a + 2)))

    crown_nodes = [n for n in node_heights if n > height * 0.45]
    for node_index, node_z in enumerate(crown_nodes):
        t = node_z / height
        stem_x = x + lean[0] * t * t
        stem_y = y + lean[1] * t * t
        stem_radius = base_radius * (1.0 - 0.34 * t)
        branch_count = 3 if node_index % 2 == 0 else 2
        for branch_index in range(branch_count):
            angle = math.tau * branch_index / branch_count + seed * 0.37 + node_index * 1.71 + random() * 0.45
            length = (0.48 + random() * 0.28) * (1.0 - t * 0.16)
            rise = 0.3 + random() * 0.26
            root = (stem_x + math.cos(angle) * stem_radius * 0.9, stem_y + math.sin(angle) * stem_radius * 0.9, node_z + 0.025)
            middle = (root[0] + math.cos(angle) * length * 0.48, root[1] + math.sin(angle) * length * 0.48, root[2] + rise * 0.42)
            tip = (root[0] + math.cos(angle) * length, root[1] + math.sin(angle) * length, root[2] + rise)
            add_twig(root, middle, 0.021 * (1 - t * 0.3), 0.014)
            add_twig(middle, tip, 0.014, 0.007)
            for leaf_index in range(5 + (branch_index % 2)):
                along = 0.15 + leaf_index * 0.135
                anchor = Vector(root).lerp(Vector(tip), along)
                side_sign = -1 if leaf_index % 2 == 0 else 1
                leaf_angle = angle + side_sign * (0.72 + random() * 0.55)
                upward = 0.12 + random() * 0.42
                direction = (math.cos(leaf_angle) * (0.8 + random() * 0.2), math.sin(leaf_angle) * (0.8 + random() * 0.2), upward)
                add_leaf(anchor, direction, 0.44 + random() * 0.3, 0.06 + random() * 0.025, (random() - 0.5) * 1.7)
            # A few terminal leaves lift the silhouette without forming a solid blob.
            for terminal in (-1, 0, 1):
                tip_direction = (math.cos(angle + terminal * 0.36), math.sin(angle + terminal * 0.36), 0.48 + random() * 0.2)
                add_leaf(Vector(tip) + Vector(tip_direction) * 0.04, tip_direction, 0.5 + random() * 0.22, 0.075, (random() - 0.5) * 1.5)

    twig_mesh = bpy.data.meshes.new(name + ' twigs')
    twig_mesh.from_pydata(branch_vertices, [], branch_faces)
    twig_mesh.update()
    twigs = bpy.data.objects.new(name + ' | fine branches', twig_mesh)
    twig_mesh.name = twigs.name
    collection.objects.link(twigs)
    twigs.data.materials.append(node_material)
    for polygon in twig_mesh.polygons:
        polygon.use_smooth = True

    leaf_mesh = bpy.data.meshes.new(name + ' pointed foliage')
    leaf_mesh.from_pydata(leaf_vertices, [], leaf_faces)
    leaf_mesh.update()
    uv_layer = leaf_mesh.uv_layers.new(name='Leaf veins UV')
    color_attribute = leaf_mesh.color_attributes.new(name='Leaf vitality', type='FLOAT_COLOR', domain='POINT')
    for item, color in zip(color_attribute.data, leaf_colors):
        item.color = color
    for polygon in leaf_mesh.polygons:
        polygon.use_smooth = True
        for loop_index in polygon.loop_indices:
            vi = leaf_mesh.loops[loop_index].vertex_index
            uv_layer.data[loop_index].uv = leaf_uvs[vi]
    leaves = bpy.data.objects.new(name + ' | pointed leaf sprays', leaf_mesh)
    leaf_mesh.name = leaves.name
    collection.objects.link(leaves)
    leaves.data.materials.append(leaf_material)
    leaves['foliage'] = 'Narrow pointed leaves with central midrib and fine side veins.'
    return obj


def make_stage(collection, ground_material):
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.055))
    floor = bpy.context.object
    floor.name = 'Matte warm-gray studio floor'
    for old_collection in list(floor.users_collection):
        old_collection.objects.unlink(floor)
    collection.objects.link(floor)
    floor.data.materials.append(ground_material)
    floor.hide_select = True
    return floor


def create_camera_and_lights(collection):
    bpy.ops.object.camera_add(location=(12.8, -29, 9.0))
    camera = bpy.context.object
    camera.name = 'Bamboo design sheet camera'
    for old_collection in list(camera.users_collection):
        old_collection.objects.unlink(camera)
    collection.objects.link(camera)
    target = Vector((0, 0, 4.65))
    camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 17.8
    camera.data.lens = 52
    bpy.context.scene.camera = camera

    lights = [
        ('Large softbox | key', (-7, -10, 14), 1700, 8.5, (1.0, 0.91, 0.78)),
        ('Large softbox | fill', (8, -6, 10), 950, 7.0, (0.78, 0.87, 1.0)),
        ('Leaf rim light', (1, 5, 12), 2100, 6.0, (0.88, 1.0, 0.72)),
    ]
    for name, location, power, size, color in lights:
        bpy.ops.object.light_add(type='AREA', location=location)
        light = bpy.context.object
        light.name = name
        light.data.energy = power
        light.data.shape = 'DISK'
        light.data.size = size
        light.data.color = color
        light.rotation_euler = (Vector((0, 0, 4.2)) - light.location).to_track_quat('-Z', 'Y').to_euler()
        for old_collection in list(light.users_collection):
            old_collection.objects.unlink(light)
        collection.objects.link(light)


def main():
    asset_collection, stage_collection = clear_scene()
    stem_image, rough_image, normal_image, leaf_image = make_textures()
    stem_mat = image_material('Deep bamboo green | fiber PBR', stem_image, 0.68, rough_image, normal_image)
    leaf_mat = image_material('Natural leaf green | veins PBR', leaf_image, 0.78)
    node_mat = bpy.data.materials.new('Olive-green raised node collar')
    node_mat.diffuse_color = (0.31, 0.39, 0.16, 1)
    node_mat.use_nodes = True
    node_bsdf = node_mat.node_tree.nodes.get('Principled BSDF')
    node_bsdf.inputs['Base Color'].default_value = (0.31, 0.39, 0.16, 1)
    node_bsdf.inputs['Roughness'].default_value = 0.58
    floor_mat = bpy.data.materials.new('Warm neutral studio backdrop')
    floor_mat.diffuse_color = (0.57, 0.56, 0.52, 1)
    floor_mat.use_nodes = True
    floor_mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.57, 0.56, 0.52, 1)
    floor_mat.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value = 0.92

    specimens = [
        ('01 | slender young bamboo', -3.7, 0.0, 6.65, 0.082, (-0.12, 0.10), 931),
        ('02 | mature bamboo', 0.0, 0.10, 8.35, 0.112, (0.12, -0.08), 1731),
        ('03 | tall broad bamboo', 3.65, 0.0, 9.55, 0.142, (-0.08, -0.12), 2941),
    ]
    for name, x, y, height, radius, lean, seed in specimens:
        make_stem(name, x, y, height, radius, lean, stem_mat, node_mat, leaf_mat, asset_collection, seed)

    make_stage(stage_collection, floor_mat)
    create_camera_and_lights(stage_collection)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = os.path.join(OUTPUT_DIR, 'bamboo-design-preview.png')
    scene.world.use_nodes = True
    world_background = scene.world.node_tree.nodes.get('Background')
    world_background.inputs['Color'].default_value = (0.46, 0.49, 0.43, 1.0)
    world_background.inputs['Strength'].default_value = 0.55
    scene.view_settings.view_transform = 'AgX'
    scene.render.film_transparent = False

    # Save an easy-to-open, camera-framed Blender project, plus a game-ready GLB.
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = None
    bpy.context.preferences.filepaths.save_version = 0
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                area.spaces.active.region_3d.view_perspective = 'CAMERA'
                area.spaces.active.shading.type = 'MATERIAL'
                area.spaces.active.shading.use_scene_world = True
                area.spaces.active.shading.use_scene_lights = True
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUTPUT_DIR, 'bamboo-design.blend'))
    for obj in asset_collection.objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = next(obj for obj in asset_collection.objects if obj.name.endswith('segmented culm'))
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUTPUT_DIR, 'bamboo-design.glb'),
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_vertex_color='NAME',
        export_vertex_color_name='Leaf vitality',
        export_all_vertex_colors=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
    )
    bpy.ops.render.render(write_still=True)
    print('BAMBOO_DESIGN_EXPORTED', len(asset_collection.objects), scene.render.filepath)


main()
