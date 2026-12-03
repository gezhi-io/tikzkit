"""Page-fixed originals, frame-fixed comparisons, and signed differences (no ink matching)."""
from PIL import Image, ImageDraw, ImageFont
import numpy as np
from antennas import qa
from sheets import overlay


def board(file,title,note,panels,scale):
    font=lambda n:ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc",n)
    cell=max(round(im.width*scale) for _,im in panels)
    height=max(round(im.height*scale) for _,im in panels)
    cw=max(365,cell+22); rh=height+48
    sheet=Image.new("RGB",(2*cw+20,100+(len(panels)+1)//2*rh),"#edf0ef")
    draw=ImageDraw.Draw(sheet)
    draw.text((16,13),title,font=font(25),fill="#183329")
    draw.text((16,50),note,font=font(15),fill="#3e5046")
    for i,(label,im) in enumerate(panels):
        x=15+i%2*cw; y=82+i//2*rh
        draw.text((x,y),label,font=font(17),fill="#183329")
        tile=im.resize((round(im.width*scale),round(im.height*scale)),Image.Resampling.LANCZOS)
        sheet.paste(tile,(x,y+26))
    sheet.save(file)


def make(stage,case,files,geometry,final,revision):
    label="Top and right titles" if case.startswith("pgfplots-") else "Public grouped bars"
    sub=stage/("top-right" if case.startswith("pgfplots-") else "grouped-bars"); sub.mkdir(exist_ok=True)
    if case=="pgfplots-legacy-outer-axis-titles":
        label="Legacy top and right titles"; sub=stage/"legacy-top-right"; sub.mkdir(exist_ok=True)
    stamp=stage.name if final else "frozen"
    keys=["pdf","rsvg","frozen/live","frozen/download"]+([stamp+"/live",stamp+"/download"] if final else [])
    def name(k):
        if k=="pdf": return "Original source | MacTeX PDF"
        if k=="rsvg": return "Strict tikztosvg | librsvg"
        a,b=k.split("/"); return ("Frozen "+revision if a=="frozen" else stamp)+" | "+("editor Render" if b=="live" else "reopened Download")
    images={k:qa.white_rgb(f) for k,f in files.items()}; scale=.63 if case.startswith("pgfplots-") else .436
    board(sub/"comparison.png",label+" | natural pages","All panels share the same physical scale and page origin. Gray beyond a white page is outside its crop.",
          [(name(k),images[k]) for k in keys],scale)
    origins={k:np.rint(v["frameMm"][:2]/qa.PX_MM).astype(int) for k,v in geometry.items()}
    corner=np.max(list(origins.values()),axis=0); extent=np.max([np.array(im.size)-origins[k] for k,im in images.items()],axis=0)
    aligned={}
    for k,im in images.items():
        out=Image.new("RGB",tuple(corner+extent),"white"); out.paste(im,tuple(corner-origins[k])); aligned[k]=out
    board(sub/"frame-comparison.png",label+" | registered to axis frame",
          "Only the painted frame's upper-left corner is aligned (nearest pixel). Titles and curves are never aligned.",
          [(name(k),aligned[k]) for k in keys],scale)
    pairs=[("Strict / Frozen Render","strict","frozen/live"),("Strict / Frozen Download","strict","frozen/download")]
    if final:
        pairs+= [("Strict / "+stamp+" Render","strict",stamp+"/live"),("Strict / "+stamp+" Download","strict",stamp+"/download"),
                 ("Frozen / "+stamp+" Render","frozen/live",stamp+"/live"),("Frozen / "+stamp+" Download","frozen/download",stamp+"/download")]
    for source,prefix,desc in [(aligned,"diff","frame-fixed"),(images,"page-diff","page-fixed")]:
        board(sub/(prefix+".png"),label+" | signed ink, "+desc,
              "Teal: reference excess. Rose: observed excess. Gray: shared ink. Strict = native SVG reopened in the same Chrome.",
              [(n,overlay(source[a],source[b])) for n,a,b in pairs],scale)
