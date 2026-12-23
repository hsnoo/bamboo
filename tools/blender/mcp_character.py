"""Build or inspect the explorer through the installed Blender MCP server.

Run with uv run --no-project --with mcp python tools/blender/mcp_character.py --build
"""
import argparse
import asyncio
import os
import shutil
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--refine", action="store_true")
    parser.add_argument("--polish", action="store_true")
    args = parser.parse_args()
    uvx = shutil.which("uvx") or str(Path.home() / ".local" / "bin" / "uvx.exe")
    server = StdioServerParameters(command=uvx, args=["mcp-for-blender"])
    with open(os.devnull, "w", encoding="utf-8") as log:
        async with stdio_client(server, errlog=log) as (reader, writer):
            async with ClientSession(reader, writer) as session:
                await session.initialize()
                if args.build:
                    path = Path(__file__).resolve().with_name("create_explorer_sheet.py")
                    code = (f"exec(compile(open({str(path)!r}, encoding='utf-8').read(), "
                            f"{str(path)!r}, 'exec'), {{'__name__': '__main__', '__file__': {str(path)!r}}})")
                    result = await session.call_tool("execute_blender_code", {
                        "code": code,
                        "user_prompt": "Model the supplied explorer character sheets in a new scene and export the asset.",
                    })
                elif args.refine or args.polish:
                    path = Path(__file__).resolve().with_name("refine_explorer_sheet.py")
                    output = Path(__file__).resolve().parents[2] / "public" / "models" / "characters"
                    code = (f"exec(compile(open({str(path)!r}, encoding='utf-8').read(), "
                            f"{str(path)!r}, 'exec'), {{'__name__': '__main__', 'POLISH_ONLY': {args.polish!r}}}); "
                            "import bpy; "
                            "asset=bpy.data.collections['Explorer | skinned asset']; "
                            "bpy.ops.object.select_all(action='DESELECT'); "
                            "[o.select_set(True) for o in asset.objects]; "
                            "bpy.context.view_layer.objects.active=bpy.data.objects['Explorer | rig']; "
                            f"bpy.ops.export_scene.gltf(filepath={str(output / 'explorer-sheet.glb')!r}, "
                            "export_format='GLB', use_selection=True, export_apply=True, export_skins=True, "
                            "export_animations=False, export_yup=True); "
                            "bpy.ops.object.select_all(action='DESELECT'); "
                            "bpy.context.preferences.filepaths.save_version=0; "
                            f"bpy.ops.wm.save_as_mainfile(filepath={str(output / 'explorer-sheet.blend')!r}, copy=True); "
                            "print('EXPLORER_REFINED')")
                    result = await session.call_tool("execute_blender_code", {
                        "code": code,
                        "user_prompt": "Refine the generated explorer to match the reference sheets and export it.",
                    })
                elif args.probe:
                    result = await session.call_tool("execute_blender_code", {
                        "code": "import bpy; print('PROBE', bpy.app.version_string, hasattr(bpy.context.object.modifiers, 'move'))",
                        "user_prompt": "Check Blender modeling API availability.",
                    })
                else:
                    result = await session.call_tool("get_scene_info", {"limit": 3})
                for item in result.content:
                    if item.type == "text":
                        print(item.text[:5000])
                if result.is_error:
                    raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
