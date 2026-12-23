"""Validate the exported explorer in a separate background Blender process."""
import bpy
import math
from pathlib import Path

path = Path(__file__).resolve().parents[2] / "public/models/characters/explorer-sheet.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(path))
scene = bpy.context.scene
rigs = [o for o in scene.objects if o.type == "ARMATURE"]
meshes = [o for o in scene.objects if o.type == "MESH"]
assert len(rigs) == 1 and len(rigs[0].data.bones) == 18
# The glTF importer creates an unskinned Icosphere for displaying bones.
meshes = [o for o in meshes if o.name != "Icosphere"]
assert meshes and all(o.vertex_groups for o in meshes)
rig = rigs[0]
sleeve = next(o for o in meshes if o.name.startswith("Sleeve.L"))


def evaluated_positions(obj):
    bpy.context.view_layer.update()
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    return [evaluated.matrix_world @ v.co for v in evaluated.data.vertices]


before = evaluated_positions(sleeve)
bone = rig.pose.bones["UpperArm.L"]
bone.rotation_mode = "XYZ"
bone.rotation_euler.x = .35
after = evaluated_positions(sleeve)
displacement = max((a-b).length for a,b in zip(before,after))
assert math.isfinite(displacement) and displacement > .01, displacement
print("VALIDATION_OK", len(meshes), "meshes,", len(rig.data.bones), "bones, pose displacement", round(displacement,4))
