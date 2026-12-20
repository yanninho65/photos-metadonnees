// Tags read for each photo (ExifTool -json -G1 -n -struct): what parseMeta() (src/app.js) uses. Shared by the
// ExifTool worker, the page's metadata cache (its key changes with this list) and tests/kotlin/compare.mjs (the
// phone index reader must give the same values).
export const READ_TAGS = [
  '-File:FileType', '-File:ImageWidth', '-File:ImageHeight', '-EXIF:Orientation', '-EXIF:Make', '-EXIF:Model',
  '-EXIF:DateTimeOriginal', '-EXIF:CreateDate', '-EXIF:ModifyDate',
  '-EXIF:OffsetTimeOriginal', '-EXIF:OffsetTime', '-EXIF:OffsetTimeDigitized',
  '-XMP-exif:DateTimeOriginal', '-XMP-exif:DateTimeDigitized', '-XMP-photoshop:DateCreated', '-XMP-xmp:CreateDate',
  '-IPTC:DateCreated', '-IPTC:TimeCreated',
  '-XMP-digiKam:TagsList', '-XMP-lr:HierarchicalSubject', '-XMP-microsoft:LastKeywordXMP', '-XMP-dc:Subject',
  '-IPTC:Keywords', '-EXIF:XPKeywords',
  '-XMP-dc:Title', '-IPTC:ObjectName', '-EXIF:XPTitle', '-XMP-acdsee:Caption',
  '-XMP-dc:Description', '-EXIF:ImageDescription', '-IPTC:Caption-Abstract',
  '-EXIF:UserComment', '-EXIF:XPComment', '-XMP-exif:UserComment', '-XMP-tiff:ImageDescription', '-XMP-acdsee:Notes',
  '-XMP-xmp:Rating', '-XMP-microsoft:RatingPercent', '-EXIF:Rating', '-EXIF:RatingPercent',
  '-XMP-dc:Creator', '-EXIF:Artist', '-IPTC:By-line', '-XMP-tiff:Artist', '-EXIF:XPAuthor',
  '-XMP-dc:Rights', '-EXIF:Copyright', '-IPTC:CopyrightNotice',
  '-GPS:GPSLatitude', '-GPS:GPSLatitudeRef', '-GPS:GPSLongitude', '-GPS:GPSLongitudeRef',
  '-GPS:GPSAltitude', '-GPS:GPSAltitudeRef',
  '-XMP-exif:GPSLatitude', '-XMP-exif:GPSLongitude', '-XMP-exif:GPSAltitude', '-XMP-exif:GPSAltitudeRef',
  '-XMP-photoshop:City', '-XMP-photoshop:State', '-XMP-photoshop:Country',
  '-XMP-iptcCore:Location', '-XMP-iptcCore:CountryCode',
  '-IPTC:City', '-IPTC:Sub-location', '-IPTC:Province-State',
  '-IPTC:Country-PrimaryLocationName', '-IPTC:Country-PrimaryLocationCode',
  '-XMP-mwg-rs:RegionInfo', '-XMP-MP:RegionInfoMP',
  // Motion photos (Samsung, Google): flags and the Google container items; Samsung trailer block name
  '-XMP-GCamera:MotionPhoto', '-XMP-GCamera:MicroVideo', '-XMP-GContainer:ContainerDirectory', '-Samsung:EmbeddedVideoType',
  '-IFD1:ThumbnailImage',
  // Videos (MP4/MOV): QuickTime header (UTC), Apple Keys, Android/QuickTime user data, iTunes-style item list
  '-QuickTime:CreateDate', '-QuickTime:Duration', '-QuickTime:ImageWidth', '-QuickTime:ImageHeight',
  '-Keys:CreationDate', '-Keys:GPSCoordinates', '-Keys:Make', '-Keys:Model',
  '-UserData:GPSCoordinates', '-UserData:Title', '-ItemList:GPSCoordinates',
  '-ItemList:Title', '-ItemList:Comment', '-ItemList:Description', '-ItemList:Artist', '-ItemList:Copyright',
];
