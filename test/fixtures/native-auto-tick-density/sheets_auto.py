"""Physical two-column pages and readable, fixed-origin details of the actual plot."""
from PIL import Image, ImageDraw, ImageFont
from antennas import qa


def sheets(stage,files,results):
    def old(k): return stage.parent/"frozen/capture"/k/files[k].name
    panels=[("MacTeX | original PDF",files["pdf"]),("Strict tikztosvg | librsvg",files["rsvg"])]
    final=stage.name!="frozen"
    panels += [("Frozen | editor Render",old("live")),("Frozen | reopened Download",old("download"))]
    if final: panels += [("Final | editor Render",files["live"]),("Final | reopened Download",files["download"])]
    faces="/System/Library/Fonts/Helvetica.ttc"
    font=ImageFont.truetype(faces,23); small=ImageFont.truetype(faces,18)
    def board(path,title,caption,rows,cols):
        width=max(im.width for _,im in rows); height=max(im.height for _,im in rows)
        step=width+20; rowh=height+47
        sheet=Image.new("RGB",(20+step*cols,92+rowh*((len(rows)+cols-1)//cols)),"#edf0ef")
        d=ImageDraw.Draw(sheet); d.text((18,12),title,font=font,fill="#172d25"); d.text((18,46),caption,font=small,fill="#304638")
        for i,(label,im) in enumerate(rows):
            x=15+(i%cols)*step; y=85+i//cols*rowh
            d.text((x,y),label,font=small,fill="#172d25");sheet.paste(im,(x,y+26))
        sheet.save(stage/path)
    def half(f):return qa.white_rgb(f).reduce(2)
    board("comparison.png","CSV dual axis | original page and real workbench captures",
          "Equal physical scale, upper-left origins. Source renders at 384 dpi; no image registration.",[(n,half(f)) for n,f in panels],2)
    right=results["live"]["axes"]["right"]["printed"]
    caption="Native: 0, 50, 100, 150, 200, 250, 300.  Captured workbench: "+", ".join(right)+"."
    def fixed(f,box,scale):
        im=qa.white_rgb(f); px=[round(v/qa.PX_MM) for v in box]
        white=Image.new("RGB",(px[2]-px[0],px[3]-px[1]),"white")
        r=(max(0,px[0]),max(0,px[1]),min(px[2],im.width),min(px[3],im.height))
        white.paste(im.crop(r),(r[0]-px[0],r[1]-px[1]))
        return white.resize((round(white.width*scale),round(white.height*scale)),Image.Resampling.LANCZOS)
    board("right-ticks.png","Right axis | ticks, labels, and ends of all four curves",caption,
          [(n,fixed(f,(124,2,151.5,70.5),.72)) for n,f in panels],len(panels))
    board("left-scale.png","Left axis | multiplier, label, and upper data curves",
          "Fixed page region, identical physical scale. The native PDF and strict SVG have different page origins.",
          [(n,fixed(f,(0,0,51,29),.75)) for n,f in panels],2)
    board("legend.png","Legend | first x ticks and both data keys",
          "Fixed page region; the labels, symbols and legend frame are shown at the same magnification.",
          [(n,fixed(f,(0,59,49,88),.75)) for n,f in panels],2)
    keys=["pdf-live","pdf-download","strict-live","strict-download","pdf-strict","live-download"]+(["frozen-live","frozen-download"] if final else [])
    board("diff.png","Signed ink differences | reference first",
          "Teal = reference excess; rose = observed excess; gray = shared ink. Compare PDF/strict for the native offset.",
          [(k,half(stage/"signed"/(k+".png"))) for k in keys],2)
