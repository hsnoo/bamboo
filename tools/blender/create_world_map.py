import bpy
import math
import os
from mathutils import Vector


WORLD = 200.0
HALF = WORLD / 2.0
GRID = 260
PATH_STEPS = 920
PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUTPUT_DIR = os.path.join(PROJECT_DIR, 'public', 'models', 'environment')


def terrain_height(x, z):
    height = (
        0.58 * math.sin(x * 0.043) * math.cos(z * 0.037)
        + 0.34 * math.sin((x + z) * 0.073)
        + 0.16 * math.cos(x * 0.12 + z * 0.08)
    )
    mounds = (
        (-58.0, 42.0, 0.62, 25.0, 22.0),
        (58.0, -38.0, 0.74, 27.0, 23.0),
        (-30.0, -72.0, 0.48, 24.0, 18.0),
        (66.0, 68.0, 0.56, 22.0, 25.0),
    )
    for cx, cz, peak, sx, sz in mounds:
        height += peak * math.exp(-0.5 * (((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2))
    return height


def path_center(z):
    return math.sin(z * 0.052) * 7.0 + math.sin(z * 0.115) * 2.0


def smoothstep(a, b, value):
    t = max(0.0, min(1.0, (value - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


def srgb_to_linear(value):
    return value / 12.92 if value < 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def make_vertex_material(name, base_color, roughness=0.94):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*base_color, 1.0)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    principled = nodes.get('Principled BSDF')
    principled.inputs['Base Color'].default_value = (*base_color, 1.0)
    principled.inputs['Roughness'].default_value = roughness
    color_attr = nodes.new('ShaderNodeVertexColor')
    color_attr.layer_name = 'TerrainTint'
    material.node_tree.links.new(color_attr.outputs['Color'], principled.inputs['Base Color'])
    return material


def create_terrain(collection):
    vertices = []
    faces = []
    colors = []
    uvs = []
    for row in range(GRID + 1):
        z = -HALF + WORLD * row / GRID
        for col in range(GRID + 1):
            x = -HALF + WORLD * col / GRID
            y = terrain_height(x, z)
            vertices.append((x, -z, y))  # glTF's Y-up export maps Blender Y to world -Z.

            variation = math.sin(x * 0.29 + math.cos(z * 0.18)) * math.cos(z * 0.31)
            broad = 0.5 + 0.5 * math.sin(x * 0.08) * math.cos(z * 0.095)
            path_distance = abs(x - path_center(z))
            path_blend = 1.0 - smoothstep(2.25, 3.25, path_distance)
            green_base = tuple(srgb_to_linear(value) for value in (0.40, 0.46, 0.29))
            soil_base = tuple(srgb_to_linear(value) for value in (0.40, 0.33, 0.23))
            grass_tint = 0.94 + broad * 0.11 + variation * 0.07
            green = tuple(channel * grass_tint for channel in green_base)
            soil = tuple(channel * (0.94 + variation * 0.08) for channel in soil_base)
            clearings = 0.0
            for cx, cz, radius in ((1.0, 2.0, 11.0), (-55.0, -20.0, 15.0), (46.0, 38.0, 16.0)):
                clearings = max(clearings, 1.0 - smoothstep(radius * 0.68, radius, math.hypot(x - cx, z - cz)))
            bright = 1.0 + clearings * 0.07
            mix = tuple((green[i] * bright) * (1.0 - path_blend) + soil[i] * path_blend for i in range(3))
            colors.append((*mix, 1.0))
            uvs.append((col / GRID, row / GRID))

            if row < GRID and col < GRID:
                a = row * (GRID + 1) + col
                b = a + 1
                c = a + GRID + 1
                d = c + 1
                faces.append((a, c, d, b))

    mesh = bpy.data.meshes.new('Terrain 200m Grid')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    terrain = bpy.data.objects.new('Terrain 200m', mesh)
    collection.objects.link(terrain)
    for polygon in mesh.polygons:
        polygon.use_smooth = True

    color_attr = mesh.color_attributes.new(name='TerrainTint', type='FLOAT_COLOR', domain='POINT')
    for item, color in zip(color_attr.data, colors):
        item.color = color

    uv_layer = mesh.uv_layers.new(name='Terrain UV')
    for polygon in mesh.polygons:
        for loop_index in polygon.loop_indices:
            vertex_index = mesh.loops[loop_index].vertex_index
            uv_layer.data[loop_index].uv = uvs[vertex_index]

    material = make_vertex_material('Soft moss and grass', (0.42, 0.49, 0.30), 0.97)
    terrain.data.materials.append(material)
    terrain['description'] = '200 x 200 meter walkable terrain with rolling hills, clearings, and a dirt trail.'
    return terrain


def create_path(collection):
    vertices = []
    faces = []
    colors = []
    for step in range(PATH_STEPS + 1):
        z = -HALF + WORLD * step / PATH_STEPS
        center = path_center(z)
        width = 3.65 + math.sin(z * 0.12) * 0.33 + math.sin(z * 0.31) * 0.11
        for column, lateral in enumerate((-0.5, -0.18, 0.18, 0.5)):
            jitter = math.sin(step * 1.73 + column * 2.1) * 0.075
            x = center + (lateral * 2.0 * width) + jitter
            y = terrain_height(x, z) + 0.035 + math.sin(step * 0.11 + column) * 0.004
            vertices.append((x, -z, y))
            grain = 0.93 + 0.055 * math.sin(step * 0.36 + column * 1.9) + 0.025 * math.cos(step * 0.09)
            earth_base = tuple(srgb_to_linear(value) for value in (0.55, 0.46, 0.33))
            colors.append((earth_base[0] * grain, earth_base[1] * grain, earth_base[2] * grain, 1.0))
        if step < PATH_STEPS:
            start = step * 4
            for column in range(3):
                a, b = start + column, start + column + 1
                c, d = start + 4 + column, start + 5 + column
                faces.append((a, c, d, b))

    mesh = bpy.data.meshes.new('Organic dirt trail surface')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    path = bpy.data.objects.new('Forest Path', mesh)
    collection.objects.link(path)
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    color_attr = mesh.color_attributes.new(name='TerrainTint', type='FLOAT_COLOR', domain='POINT')
    for item, color in zip(color_attr.data, colors):
        item.color = color
    material = make_vertex_material('Warm packed earth', (0.48, 0.37, 0.23), 1.0)
    path.data.materials.append(material)
    path['description'] = 'A gently winding packed-earth trail that follows the terrain.'
    return path


def main():
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for collection in list(bpy.data.collections):
        if collection.name != 'Collection':
            bpy.data.collections.remove(collection)

    scene = bpy.context.scene
    environment = bpy.data.collections.new('Bamboo World Map')
    scene.collection.children.link(environment)
    terrain = create_terrain(environment)
    path = create_path(environment)

    scene.render.engine = 'BLENDER_EEVEE'
    scene.world.color = (0.18, 0.22, 0.16)
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'

    bpy.ops.object.select_all(action='DESELECT')
    terrain.select_set(True)
    path.select_set(True)
    bpy.context.view_layer.objects.active = terrain

    bpy.ops.wm.save_as_mainfile(filepath=OUTPUT_DIR + '/bamboo-world-map.blend')
    bpy.ops.export_scene.gltf(
        filepath=OUTPUT_DIR + '/bamboo-world-map.glb',
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_vertex_color='NAME',
        export_vertex_color_name='TerrainTint',
        export_all_vertex_colors=True,
        export_materials='EXPORT',
    )
    print('BAMBOO_MAP_EXPORTED', len(terrain.data.vertices), len(terrain.data.polygons), len(path.data.vertices), len(path.data.polygons))


main()
