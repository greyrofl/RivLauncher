import { useEffect, useRef, useState } from 'react';
import { ReactSkinview3d } from 'react-skinview3d';
import type { SkinViewer } from 'skinview3d';
import { api } from '../api';
import defaultSkin from '../assets/default-skin.png';

interface Props {
  uuid: string;
  width?: number;
  height?: number;
  autoRotate?: boolean;
}

/**
 * Превью скина игрока по uuid. Тянет текстуры с сервера через api.fetchPlayerTextures,
 * при ошибке или отсутствии скина показывает дефолтный.
 */
export default function SkinPreview({ uuid, width = 240, height = 320, autoRotate = true }: Props) {
  const [skinUrl, setSkinUrl] = useState<string | null>(null);
  const [capeUrl, setCapeUrl] = useState<string | null>(null);
  const [model, setModel] = useState<'classic' | 'slim'>('classic');
  const viewerRef = useRef<SkinViewer | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!uuid) return;
    api
      .fetchPlayerTextures(uuid)
      .then((textures) => {
        if (cancelled) return;
        setSkinUrl(textures.skinUrl ?? null);
        setCapeUrl(textures.capeUrl ?? null);
        if (textures.skinModel === 'slim') setModel('slim');
        else if (textures.skinModel === 'default') setModel('classic');
      })
      .catch((err) => console.log('fetch textures error:', err));
    return () => {
      cancelled = true;
    };
  }, [uuid]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.loadSkin(skinUrl || defaultSkin, { model: model === 'slim' ? 'slim' : 'default' });
  }, [skinUrl, model]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (capeUrl) viewer.loadCape(capeUrl);
    else viewer.resetCape();
  }, [capeUrl]);

  useEffect(
    () => () => {
      viewerRef.current?.dispose();
      viewerRef.current = null;
    },
    [],
  );

  return (
    <ReactSkinview3d
      skinUrl={skinUrl || defaultSkin}
      capeUrl={capeUrl || undefined}
      width={width}
      height={height}
      onReady={({ viewer }) => {
        viewerRef.current = viewer;
        viewer.autoRotate = autoRotate;
        viewer.autoRotateSpeed = 1.2;
      }}
    />
  );
}
