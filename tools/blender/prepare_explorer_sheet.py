"""Finalize only the newly generated sheet copy and render its review views.

Run against explorer-sheet.blend in background Blender after the MCP build.
"""
import bpy
from pathlib import Path
from mathutils import Vector

scene = bpy.context.scene
if scene.name != "BAMBOO Explorer Sheet":
    raise RuntimeError(f"Unexpected active scene: {scene.name}")
out = Path(bpy.data.filepath).parent

# The MCP build saves a copy so the original live scene stays untouched.
# Remove other scenes from this copy only.
for other in list(bpy.data.scenes):
    if other != scene:
        bpy.data.scenes.remove(other)
bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)

asset = bpy.data.collections["Explorer | skinned asset"]
studio = bpy.data.collections["Studio | preview only"]
studio.hide_select = True
for obj in studio.objects:
    if obj.type in {"CAMERA", "LIGHT"}:
        obj.hide_set(True)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.overlay.show_overlays = True

bpy.ops.object.select_all(action="DESELECT")
for obj in asset.objects:
    obj.select_set(True)
rig = bpy.data.objects["Explorer | rig"]
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=str(out / "explorer-sheet.glb"), export_format="GLB",
                          use_selection=True, export_apply=True, export_skins=True,
                          export_animations=False, export_yup=True)
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out / "explorer-sheet.blend"))

scene.render.threads_mode = "FIXED"
scene.render.threads = 12
scene.render.filepath = str(out / "explorer-sheet-preview.png")
bpy.ops.render.render(write_still=True)
camera = scene.camera
camera.location = Vector((-4.0,7.5,3.65))*.55
camera.rotation_euler = (Vector((0,0,1.70))*.55-camera.location).to_track_quat("-Z","Y").to_euler()
scene.render.filepath = str(out / "explorer-sheet-back.png")
bpy.ops.render.render(write_still=True)
print("EXPLORER_PREVIEWS_COMPLETE")
