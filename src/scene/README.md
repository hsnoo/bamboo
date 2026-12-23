# 힐링 분지

논리 지도 좌표는 X와 Z가 각각 0~200이며 +Z가 북쪽입니다. 이미지 좌하단은 (0, 0), 우상단은 (200, 200)입니다. Three.js의 화면 북쪽은 -Z이므로 장면 빌더가 논리 Z를 `200 - Z`로 변환합니다. 기존 게임은 중심 원점을 유지하며 `(x - 100, 100 - z)`로 연결합니다.

## 주요 파일

- `createBasinLayout.ts` — 내부 지형과 랜드마크 조립
- `landmarks/anchors.ts` — 교체 가능한 `AnchorRegistry`
- `landmarks/sacredTree.ts` — 고목과 선돌 광장
- `landmarks/bambooTrail.ts` — 사당과 돌길
- `landmarks/bambooGrove.ts`, `bambooModels.ts` — 세 종류 대나무 군락, GLB 및 거리별 모델
- `landmarks/dimensions.ts` — 건물 배율과 기초 충돌 치수
- `landmarks/hotSpring.ts` — 2단 폭포, 온천과 데크
- `landmarks/villageDock.ts` — 마을, 찻집, 물레방아와 부두
- `landmarks/meadowGazebo.ts` — 들꽃 언덕과 정자
- `terrain/riverAndPaths.ts` — 수로, 6개 목교, 흙길, 지형과 이동 높이
- `createBasinEnvironment.ts` — 외곽 스커트와 230·430·680m 산맥
- `createSkyDome.ts`, `createAtmosphere.ts` — 하늘, 지수 안개와 시간대
- `setupThirdPersonCamera.ts` — 카메라 경계와 검수 프리셋
- `buildHealingBasinScene.ts` — 장면 연결과 자원 해제
- `mountHealingBasinDemo.ts` — 독립 검수 화면

## 연결

```ts
const basin = buildHealingBasinScene(scene, {
  camera,
  seed: 1847,
  timeOfDay: 'morning',
});

// 렌더링 전에 호출합니다.
basin.update(deltaSeconds, camera);
basin.setTimeOfDay('sunset', 2);

// 장면을 해제할 때 호출합니다.
basin.dispose();
```

기본 랜드마크는 외부 모델 없이 생성됩니다. `anchors`로 특정 빌더를 교체할 수 있습니다. 빌더는 논리 지도 좌표의 Object3D를 반환합니다. 호출자가 만든 재질과 지오메트리는 호출자가 정리합니다.

```ts
const basin = buildHealingBasinScene(scene, {
  anchors: {
    sacredTree: ({ height }) => {
      const tree = new THREE.Group();
      tree.position.set(100, height(100, 105), 105);
      // 자체 모델을 tree에 추가합니다.
      return tree;
    },
  },
});
```

별도의 내부 지형을 사용할 때는 `layout: false`와 렌더 좌표 기준 `sampleHeight`, `waterOutlets`를 전달합니다. 기본 설정은 북쪽 상류, 남서쪽 출구, 남동쪽 지류를 외곽 협곡에 연결합니다. 발광 재질은 `glowMaterials`로 등록할 수 있습니다.

## 조절

- `ATMOSPHERE_PRESETS`에서 안개 밀도, 태양 방향과 시간대 색을 조절합니다.
- `stableSunShadows.ts`는 카메라 주변 64m 그림자 영역을 텍셀에 정렬하고 인접 태양 방향의 그림자를 섞습니다. 그림자 범위와 해상도는 `SHADOW_EXTENT`, `shadowSize`에서 조절합니다.
- `BUILDING_SCALE`은 건물 배율, `BAMBOO_SCALE`은 대나무 배율입니다. `CLUSTERS`로 군락 위치와 수를 조절합니다.
- 근거리 대나무는 `public/models/environment/bamboo-design.glb`의 세 가지 모델과 PBR 텍스처를 사용합니다. 멀어지거나 로딩에 실패하면 간소화된 3D 모델을 사용합니다.
- `RIVERS`, `POOLS`, `LAYOUT_ROUTES`, `BRIDGE_KNOTS`에서 물길과 동선을 조절합니다.
- `waterOutlets`의 각도는 렌더 좌표에서 +X를 0, +Z를 90도로 측정합니다. 최대 세 곳을 지원합니다.
- `outerBamboo: false`로 외곽 대나무를 끌 수 있습니다.
- 게임에서는 서버의 5~10분 주기를 따릅니다. 독립 검수 화면에는 수동 시간대 선택이 남아 있습니다.

## 검수

`npm run dev` 후 `/?scene=basin`을 엽니다.

- 네 모서리와 중앙에서 45도 간격으로 회전하고 줌아웃합니다.
- 북쪽 상류, 동쪽 2단 온천, 남서쪽 부두, 남동쪽 정자의 연결을 확인합니다.
- 6개 다리와 부두의 이동 높이, 흙길의 수로 횡단을 확인합니다.
- 아침·노을·밤을 전환하며 안개, 발광과 수평선을 확인합니다.

`npm run test:layout`, `npm run test:basin`, `npm run build`로 코드 검사를 실행합니다.
