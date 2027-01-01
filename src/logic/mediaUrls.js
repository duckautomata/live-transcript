import { server } from "../config";

/**
 * @param {string} mediaBaseUrl the mediaBaseUrl that we received from the server
 * @param {string} wsKey the key that we are currently connected to
 * @param {string} streamId the stream of the audio we want to grab
 * @param {string} fileId the id of the audio file you want to play
 * @returns {string} the full url to play the audio
 */
export const playAudioUrl = (mediaBaseUrl, wsKey, streamId, fileId) => {
    if (!wsKey || !streamId || !fileId) {
        return undefined;
    } else if (mediaBaseUrl === "") {
        return `${server}/${wsKey}/stream/${streamId}/audio/${fileId}.m4a`;
    } else {
        return `${mediaBaseUrl}/${wsKey}/${streamId}/audio/${fileId}.m4a`;
    }
};

/**
 * @param {string} mediaBaseUrl the mediaBaseUrl that we received from the server
 * @param {string} wsKey the key that we are currently connected to
 * @param {string} streamId the stream of the audio
 * @param {string} fileId the id of the audio file
 * @param {string} lineId the id of the line this is for. Used to name the download file.
 * @returns {string} the full url to download the audio
 */
export const downloadAudioUrl = (mediaBaseUrl, wsKey, streamId, fileId, lineId) => {
    if (!wsKey || !streamId || !fileId) {
        return undefined;
    } else if (mediaBaseUrl === "") {
        return `${server}/${wsKey}/download/${streamId}/audio/${fileId}.m4a?name=${streamId}_${lineId}`;
    } else {
        return `${mediaBaseUrl}/${wsKey}/${streamId}/audio/${fileId}.m4a?download=true&name=${streamId}_${lineId}.m4a`;
    }
};

/**
 * @param {string} mediaBaseUrl the mediaBaseUrl that we received from the server
 * @param {string} wsKey the key that we are currently connected to
 * @param {string} streamId the stream of the clip
 * @param {string} fileId the id of the clip file
 * @param {string} fileFormat the id of the line this is for. Used to name the download file.
 * @returns {string} the full url to play the clip
 */
export const playClipUrl = (mediaBaseUrl, wsKey, streamId, fileId, fileFormat) => {
    if (!wsKey || !streamId || !fileId) {
        return undefined;
    } else if (mediaBaseUrl === "") {
        return `${server}/${wsKey}/stream/${streamId}/clips/${fileId}.${fileFormat}`;
    } else {
        return `${mediaBaseUrl}/${wsKey}/${streamId}/clips/${fileId}.${fileFormat}`;
    }
};

/**
 * @param {string} mediaBaseUrl the mediaBaseUrl that we received from the server
 * @param {string} wsKey the key that we are currently connected to
 * @param {string} streamId the stream of the clip
 * @param {string} fileId the id of the clip file
 * @param {string} fileFormat the id of the line this is for. Used to name the download file.
 * @param {string} downloadName the id of the line this is for. Used to name the download file.
 * @returns {string} the full url to download the clip
 */
export const downloadClipUrl = (mediaBaseUrl, wsKey, streamId, fileId, fileFormat, downloadName) => {
    if (!downloadName) {
        downloadName = `clip_${streamId}_${fileId}`;
    }
    if (!wsKey || !streamId || !fileId || !fileFormat) {
        return undefined;
    } else if (mediaBaseUrl === "") {
        return `${server}/${wsKey}/download/${streamId}/clips/${fileId}.${fileFormat}?name=${encodeURIComponent(downloadName)}`;
    } else {
        return `${mediaBaseUrl}/${wsKey}/${streamId}/clips/${fileId}.${fileFormat}?download=true&name=${encodeURIComponent(downloadName)}.${fileFormat}`;
    }
};

// How the server names the sizes of a frame. "thumb" is 180px on its longer side, "medium" 320px, and "full"
// is the video's own resolution. "legacy" is the single .jpg that streams from before those sizes have; it
// can go, along with every `fallbackSrc`, once the last of those streams has expired from storage (7 days).
const FRAME_FILES = { thumb: "_t.webp", medium: "_m.webp", full: ".webp", legacy: ".jpg" };

/**
 * @param {string} mediaBaseUrl the mediaBaseUrl that we received from the server
 * @param {string} wsKey the key that we are currently connected to
 * @param {string} streamId the stream of the frame
 * @param {string} fileId the id of the line's media file
 * @param {"thumb" | "medium" | "full" | "legacy"} size which of the frame's files to load
 * @returns {string} the full url of the frame
 */
export const getFrameUrl = (mediaBaseUrl, wsKey, streamId, fileId, size) => {
    if (!wsKey || !streamId || !fileId) {
        return undefined;
    } else if (mediaBaseUrl === "") {
        return `${server}/${wsKey}/frame/${streamId}/${fileId}${FRAME_FILES[size]}`;
    } else {
        return `${mediaBaseUrl}/${wsKey}/${streamId}/frame/${fileId}${FRAME_FILES[size]}`;
    }
};

/**
 * The image props for a frame shown as a grid tile (about 184px on its longer side). The browser loads the
 * one file that suits its screen: the medium one on a high-density display such as a phone.
 * @param {string} mediaBaseUrl the mediaBaseUrl that we received from the server
 * @param {string} wsKey the key that we are currently connected to
 * @param {string} streamId the stream of the frame
 * @param {string} fileId the id of the line's media file
 * @returns {{ src?: string, srcSet?: string, fallbackSrc?: string }}
 */
export const frameThumbnail = (mediaBaseUrl, wsKey, streamId, fileId) => {
    const url = (size) => getFrameUrl(mediaBaseUrl, wsKey, streamId, fileId, size);
    const src = url("thumb");
    if (!src) return {};
    return { src, srcSet: `${src} 1x, ${url("medium")} 2x`, fallbackSrc: url("legacy") };
};
