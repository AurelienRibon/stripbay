import type { LaunchFilmOf } from '../../launch-films';
import { pass } from '../../readme/studio';

export const dictate: LaunchFilmOf = () => ({
  opensOn: '/a/storm',
  async scene(desk) {
    await pass(desk.studio, 200);
    await desk.zoomOn('.quick-add', { ms: 700 });
    await desk.zoomOut({ ms: 300 });
  },
});
