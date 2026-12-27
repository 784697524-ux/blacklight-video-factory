// Only a known platform management route can count as a redirect after a click.
import {editorURL} from "./publish.js";

const management={
  douyin:["/creator-micro/content/manage"],
  kuaishou:["/article/manage/video"],
  wechat:["/platform/post/list"],
  bilibili:["/platform/upload-manager/article","/platform/upload-manager/article/video"]
};
export function resultPage(platform,url){
  try {
    const page=new URL(url);
    return page.origin===new URL(editorURL(platform)).origin &&
      management[platform].includes(page.pathname.replace(/\/$/,""));
  } catch {return false;}
}
