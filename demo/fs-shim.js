import { STAGE_FILES } from 'virtual:stage-data';
export const existsSync = () => true;
export const readdirSync = () => Object.keys(STAGE_FILES);
export const readFileSync = (p) => STAGE_FILES[String(p).split('/').pop()];
